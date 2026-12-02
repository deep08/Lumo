import secrets
import unittest
from unittest.mock import patch

from postgrest.exceptions import APIError

from app import (
    app,
    get_user_memory,
    memory_error_summary,
    parse_device_token_hash,
    update_user_memory,
)


def _unavailable(*_args, **_kwargs):
    raise RuntimeError("supabase unavailable")


def _claude_reply(*_args, **_kwargs):
    return {"text": "Oats work well with curd.", "chips": ["Make it a complete meal"]}


def _claude_reply_with_memory(*_args, **_kwargs):
    return {
        "text": "Keep poha as your usual breakfast.",
        "chips": [],
        "memory": {"usual_breakfast": "poha"},
    }


class MemoryUnavailableTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.token = secrets.token_bytes(32).hex()
        self.headers = {
            "Authorization": "Bearer " + self.token,
            "Content-Type": "application/json",
        }
        self.body = {"messages": [{"role": "user", "content": "What can I eat for breakfast?"}]}

    def test_memory_error_summary_keeps_code_and_redacts_secrets(self):
        leaked_hash = "a" * 64
        error = APIError({
            "code": "PGRST301",
            "message": (
                "No suitable key or wrong key type for "
                "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature"
            ),
            "details": "stored preference vegetable poha " + leaked_hash,
            "hint": "Bearer sb_secret_abcdefghijklmnopqrstuvwxyz",
        })
        summary = memory_error_summary(error)
        self.assertIn("code=PGRST301", summary)
        self.assertIn("message=No suitable key or wrong key type for [redacted]", summary)
        self.assertNotIn("eyJ", summary)
        self.assertNotIn("sb_secret", summary)
        self.assertNotIn(leaked_hash, summary)
        self.assertNotIn("poha", summary)
        self.assertNotIn("hint=", summary)
        self.assertNotIn("details=", summary)

    def test_get_user_memory_returns_none_when_supabase_raises(self):
        token_hash = parse_device_token_hash("Bearer " + self.token)
        with patch("app.get_supabase", side_effect=_unavailable):
            self.assertIsNone(get_user_memory(token_hash))

    def test_update_user_memory_returns_none_when_supabase_raises(self):
        token_hash = parse_device_token_hash("Bearer " + self.token)
        with patch("app.get_supabase", side_effect=_unavailable):
            self.assertIsNone(update_user_memory({"usual_breakfast": "poha"}, token_hash=token_hash))

    def test_chat_continues_when_memory_load_fails(self):
        with patch("app.get_supabase", side_effect=_unavailable), patch(
            "app.request_claude_reply", side_effect=_claude_reply
        ) as claude:
            response = self.client.post("/api/chat", json=self.body, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["text"], "Oats work well with curd.")
        self.assertNotIn("memory", data)
        self.assertNotIn("error", data)
        system = claude.call_args.args[0]
        self.assertIn("Lasting food facts: not available for this request.", system)

    def test_chat_continues_when_memory_save_fails(self):
        with patch("app.get_user_memory", return_value={}), patch(
            "app.get_supabase", side_effect=_unavailable
        ), patch("app.request_claude_reply", side_effect=_claude_reply_with_memory):
            response = self.client.post("/api/chat", json=self.body, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["text"], "Keep poha as your usual breakfast.")
        self.assertNotIn("memory", data)
        self.assertNotIn("error", data)

    def test_chat_without_token_skips_memory_and_still_replies(self):
        with patch("app.get_supabase", side_effect=_unavailable) as supabase, patch(
            "app.request_claude_reply", side_effect=_claude_reply
        ):
            response = self.client.post("/api/chat", json=self.body)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["text"], "Oats work well with curd.")
        supabase.assert_not_called()


if __name__ == "__main__":
    unittest.main()
