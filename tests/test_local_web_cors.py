import os
import unittest

from app import app


class LocalWebCorsTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_localhost_preflight_allows_authorization(self):
        response = self.client.options(
            "/api/chat",
            headers={
                "Origin": "http://localhost:8081",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,authorization",
            },
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "http://localhost:8081")
        self.assertEqual(response.headers["Vary"], "Origin")
        allow_headers = response.headers["Access-Control-Allow-Headers"]
        self.assertIn("Content-Type", allow_headers)
        self.assertIn("Authorization", allow_headers)
        self.assertIn("POST", response.headers["Access-Control-Allow-Methods"])
        self.assertIn("OPTIONS", response.headers["Access-Control-Allow-Methods"])
        self.assertNotEqual(response.headers["Access-Control-Allow-Origin"], "*")

    def test_loopback_preflight_is_allowed(self):
        response = self.client.options(
            "/api/chat",
            headers={"Origin": "http://127.0.0.1:8081"},
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "http://127.0.0.1:8081")

    def test_private_lan_origins_are_allowed(self):
        for origin in (
            "http://192.168.1.7:8081",
            "http://10.0.0.8:8081",
            "http://172.16.5.4:19006",
        ):
            response = self.client.options("/api/chat", headers={"Origin": origin})
            self.assertEqual(response.status_code, 204, origin)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], origin)
            self.assertNotEqual(response.headers["Access-Control-Allow-Origin"], "*")

    def test_foreign_lan_and_wildcard_origins_are_rejected(self):
        for origin in (
            "https://evil.example",
            "https://192.168.1.7:8081",
            "http://192.168.1.7",
            "http://8.8.8.8:8081",
            "http://172.15.0.1:8081",
            "http://192.168.1.7.evil.example:8081",
            "http://localhost.evil.example:8081",
            "https://localhost:8081",
            "null",
            "*",
        ):
            response = self.client.options("/api/chat", headers={"Origin": origin})
            self.assertEqual(response.status_code, 403, origin)
            self.assertNotIn("Access-Control-Allow-Origin", response.headers)

    def test_chat_error_keeps_local_cors_without_opening_other_routes(self):
        denied = self.client.post("/api/chat", json={}, headers={"Origin": "http://localhost:8081"})
        self.assertEqual(denied.status_code, 400)
        self.assertEqual(denied.headers["Access-Control-Allow-Origin"], "http://localhost:8081")
        self.assertNotIn("Access-Control-Allow-Credentials", denied.headers)

        native = self.client.post("/api/chat", json={})
        self.assertEqual(native.status_code, 400)
        self.assertNotIn("Access-Control-Allow-Origin", native.headers)

        home = self.client.get("/", headers={"Origin": "http://localhost:8081"})
        self.assertNotIn("Access-Control-Allow-Origin", home.headers)

        webhook = self.client.get("/webhook", headers={"Origin": "http://localhost:8081"})
        self.assertNotIn("Access-Control-Allow-Origin", webhook.headers)

    def test_configured_https_origin_is_allowed(self):
        previous = os.environ.get("LUMO_WEB_ORIGINS")
        os.environ["LUMO_WEB_ORIGINS"] = "https://app.example.com, http://insecure.example, *"
        try:
            allowed = self.client.options(
                "/api/chat",
                headers={"Origin": "https://app.example.com"},
            )
            self.assertEqual(allowed.status_code, 204)
            self.assertEqual(allowed.headers["Access-Control-Allow-Origin"], "https://app.example.com")
            rejected = self.client.options("/api/chat", headers={"Origin": "https://evil.example"})
            self.assertEqual(rejected.status_code, 403)
            self.assertNotIn("Access-Control-Allow-Origin", rejected.headers)
            insecure = self.client.options(
                "/api/chat",
                headers={"Origin": "http://insecure.example"},
            )
            self.assertEqual(insecure.status_code, 403)
        finally:
            if previous is None:
                os.environ.pop("LUMO_WEB_ORIGINS", None)
            else:
                os.environ["LUMO_WEB_ORIGINS"] = previous

    def test_railway_rejects_local_http_origins(self):
        previous_origins = os.environ.get("LUMO_WEB_ORIGINS")
        previous_railway = os.environ.get("RAILWAY_ENVIRONMENT")
        os.environ["LUMO_WEB_ORIGINS"] = "https://app.example.com"
        os.environ["RAILWAY_ENVIRONMENT"] = "production"
        try:
            local = self.client.options(
                "/api/chat",
                headers={"Origin": "http://192.168.1.7:8081"},
            )
            self.assertEqual(local.status_code, 403)
            self.assertNotIn("Access-Control-Allow-Origin", local.headers)
            hosted = self.client.options(
                "/api/chat",
                headers={"Origin": "https://app.example.com"},
            )
            self.assertEqual(hosted.status_code, 204)
            self.assertEqual(hosted.headers["Access-Control-Allow-Origin"], "https://app.example.com")
        finally:
            if previous_origins is None:
                os.environ.pop("LUMO_WEB_ORIGINS", None)
            else:
                os.environ["LUMO_WEB_ORIGINS"] = previous_origins
            if previous_railway is None:
                os.environ.pop("RAILWAY_ENVIRONMENT", None)
            else:
                os.environ["RAILWAY_ENVIRONMENT"] = previous_railway


if __name__ == "__main__":
    unittest.main()
