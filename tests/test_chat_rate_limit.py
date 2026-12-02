import os
import secrets
import unittest
from unittest.mock import patch

import app as app_module
from app import CHAT_RATE_LIMIT_ERROR, ChatRateLimiter


def _claude_reply(*_args, **_kwargs):
    return {"text": "Oats work well with curd.", "chips": []}


class ChatRateLimitTests(unittest.TestCase):
    def setUp(self):
        self.client = app_module.app.test_client()
        self.body = {"messages": [{"role": "user", "content": "What can I eat for breakfast?"}]}
        self.limiter = ChatRateLimiter(device_limits=((3600, 2),), ip_limits=((3600, 3),))
        self.original = app_module.chat_rate_limiter
        app_module.chat_rate_limiter = self.limiter

    def tearDown(self):
        app_module.chat_rate_limiter = self.original

    def token(self):
        return secrets.token_bytes(32).hex()

    def post(self, token=None, forwarded=None):
        headers = {}
        if token:
            headers["Authorization"] = "Bearer " + token
        if forwarded:
            headers["X-Forwarded-For"] = forwarded
        return self.client.post("/api/chat", json=self.body, headers=headers)

    def test_missing_token_counts_toward_the_ip_limit(self):
        with patch("app.request_claude_reply", side_effect=_claude_reply) as claude:
            statuses = [self.post().status_code for _ in range(4)]
        self.assertEqual(statuses, [200, 200, 200, 429])
        self.assertEqual(claude.call_count, 3)
        denied = self.post()
        self.assertEqual(denied.status_code, 429)
        self.assertEqual(denied.get_json()["error"], CHAT_RATE_LIMIT_ERROR)
        self.assertNotIn("memory", denied.get_json())

    def test_new_device_token_does_not_reset_the_ip_limit(self):
        first = self.token()
        second = self.token()
        with patch("app.get_user_memory", return_value={}), patch(
            "app.request_claude_reply", side_effect=_claude_reply
        ):
            self.assertEqual(self.post(first).status_code, 200)
            self.assertEqual(self.post(first).status_code, 200)
            self.assertEqual(self.post(first).status_code, 429)
            self.assertEqual(self.post(second).status_code, 200)
            self.assertEqual(self.post(second).status_code, 429)
            self.assertEqual(self.post(self.token()).status_code, 429)

    def test_forwarded_for_uses_the_proxy_appended_address(self):
        with patch("app.request_claude_reply", side_effect=_claude_reply):
            for _ in range(3):
                response = self.post(forwarded="1.2.3.4, 203.0.113.8")
                self.assertEqual(response.status_code, 200)
            spoofed = self.post(forwarded="9.9.9.9, 203.0.113.8")
        self.assertEqual(spoofed.status_code, 429)

    def test_limited_response_keeps_local_cors(self):
        with patch("app.request_claude_reply", side_effect=_claude_reply):
            for _ in range(3):
                self.post()
            denied = self.client.post(
                "/api/chat",
                json=self.body,
                headers={"Origin": "http://localhost:8081"},
            )
        self.assertEqual(denied.status_code, 429)
        self.assertEqual(denied.headers["Access-Control-Allow-Origin"], "http://localhost:8081")

    def test_global_limit_applies_across_devices_and_addresses(self):
        app_module.chat_rate_limiter = ChatRateLimiter(
            device_limits=((3600, 10),),
            ip_limits=((3600, 10),),
            global_limits=((86400, 3),),
        )
        with patch("app.request_claude_reply", side_effect=_claude_reply) as claude:
            statuses = [
                self.post(self.token(), forwarded=f"203.0.113.{index}").status_code
                for index in range(4)
            ]
        self.assertEqual(statuses, [200, 200, 200, 429])
        self.assertEqual(claude.call_count, 3)

    def test_environment_overrides_defaults_and_invalid_values_fall_back(self):
        names = {
            "LUMO_CHAT_DEVICE_HOURLY": "7",
            "LUMO_CHAT_DEVICE_DAILY": "11",
            "LUMO_CHAT_IP_HOURLY": "13",
            "LUMO_CHAT_IP_DAILY": "17",
            "LUMO_CHAT_GLOBAL_DAILY": "nope",
        }
        previous = {name: os.environ.get(name) for name in names}
        os.environ.update(names)
        try:
            limiter = ChatRateLimiter()
        finally:
            for name, value in previous.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value
        self.assertEqual(limiter.device_limits, ((3600, 7), (86400, 11)))
        self.assertEqual(limiter.ip_limits, ((3600, 13), (86400, 17)))
        self.assertEqual(limiter.global_limits, ((86400, 500),))


if __name__ == "__main__":
    unittest.main()
