import json
import secrets
import threading
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import app as app_module
from app import (
    ChatRateLimiter,
    analytics_session_flags,
    app,
    build_analytics_record,
    parse_device_token_hash,
    session_flags_for_device,
)


ROOT = Path(__file__).resolve().parents[1]
EVENT_ID = "11111111-1111-4111-8111-111111111111"
SESSION_ID = "22222222-2222-4222-8222-222222222222"
NOW = datetime(2026, 12, 3, 4, 30, tzinfo=timezone.utc)


def token():
    return secrets.token_bytes(32).hex()


def event(name, properties, **overrides):
    body = {
        "event_id": EVENT_ID,
        "session_id": SESSION_ID,
        "event_name": name,
        "occurred_at": NOW.isoformat(),
        "platform": "ios",
        "properties": properties,
    }
    body.update(overrides)
    return body


class AnalyticsSchemaTests(unittest.TestCase):
    def test_migration_locks_down_events_and_keeps_internal_devices_out_of_reports(self):
        sql = (ROOT / "supabase/migrations/20261203120000_product_events.sql").read_text(encoding="utf-8")
        lowered = sql.lower()
        self.assertIn("enable row level security", lowered)
        self.assertIn("revoke all on table public.product_events from anon", lowered)
        self.assertIn("revoke all on table public.analytics_exclusions from anon", lowered)
        self.assertIn("revoke all on table public.product_events_report from anon", lowered)
        self.assertIn("security_invoker = true", lowered)
        self.assertNotIn("to anon", lowered)
        self.assertNotIn("to authenticated", lowered)
        self.assertNotRegex(lowered, r"grant[^\n]+to anon")

    def test_report_queries_cover_the_testing_questions_and_exclude_internal_devices(self):
        sql = (ROOT / "supabase/queries/product_analytics.sql").read_text(encoding="utf-8")
        for phrase in (
            "product_events_report",
            "analytics_exclusions",
            "Asia/Kolkata",
            "message_sent",
            "meal_recommendation_displayed",
            "shortcut_selected",
            "photo_attached",
            "recipe_opened",
            "share_clicked",
            "ai_response_received",
            "ai_response_failed",
            "session_started",
        ):
            self.assertIn(phrase, sql)
        for line in sql.splitlines():
            stripped = line.strip().lower()
            if stripped.startswith("--"):
                continue
            self.assertFalse(stripped.startswith("insert"), line)
            self.assertFalse(stripped.startswith("update"), line)
            self.assertFalse(stripped.startswith("delete"), line)


class AnalyticsVisitTests(unittest.TestCase):
    def test_same_kolkata_day_reloads_are_not_returning_visits(self):
        now = datetime(2026, 12, 3, 4, 30, tzinfo=timezone.utc)  # 10:00 IST
        earlier_today = datetime(2026, 12, 2, 18, 45, tzinfo=timezone.utc)  # 00:15 IST
        self.assertEqual(
            analytics_session_flags(earlier_today, now),
            {"first_visit": False, "returning": False},
        )

    def test_a_previous_kolkata_day_is_a_returning_visit(self):
        now = datetime(2026, 12, 2, 19, 0, tzinfo=timezone.utc)  # 00:30 IST on Dec 3
        previous_evening = datetime(2026, 12, 2, 18, 0, tzinfo=timezone.utc)  # 23:30 IST on Dec 2
        self.assertEqual(
            analytics_session_flags(previous_evening, now),
            {"first_visit": False, "returning": True},
        )

    def test_the_first_session_is_not_a_return(self):
        self.assertEqual(
            analytics_session_flags(None, NOW),
            {"first_visit": True, "returning": False},
        )

    def test_storage_failure_does_not_invent_a_first_or_returning_visit(self):
        with patch("app.get_supabase", side_effect=RuntimeError("supabase down")):
            self.assertEqual(session_flags_for_device("ab" * 32, NOW), {})


class AnalyticsRequestTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.token = token()
        self.original_limiter = app_module.analytics_rate_limiter
        app_module.analytics_rate_limiter = ChatRateLimiter(
            device_limits=((3600, 100),),
            ip_limits=((3600, 100),),
            global_limits=((86400, 100),),
        )
        self.inserted = []
        self.insert_patch = patch(
            "app.insert_product_event",
            side_effect=self.capture,
        )
        self.insert_patch.start()

    def tearDown(self):
        self.insert_patch.stop()
        app_module.analytics_rate_limiter = self.original_limiter

    def capture(self, row):
        self.inserted.append(row)

    def post(self, body, auth=True, origin=None):
        headers = {}
        if auth:
            headers["Authorization"] = "Bearer " + self.token
        if origin:
            headers["Origin"] = origin
        return self.client.post("/api/events", json=body, headers=headers)

    def test_event_stores_the_device_hash_and_not_the_token_or_message(self):
        meal = "poha with curd"
        response = self.post(
            event(
                "ai_response_received",
                {"duration_ms": 1400, "has_photo": True, "has_recommendation": False, "text": meal},
            )
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.inserted, [])

        accepted = self.post(
            event(
                "ai_response_received",
                {"duration_ms": 1400, "has_photo": True, "has_recommendation": False},
                event_id="33333333-3333-4333-8333-333333333333",
            )
        )
        self.assertEqual(accepted.status_code, 204)
        row = self.inserted[0]
        self.assertEqual(row["token_hash"], parse_device_token_hash("Bearer " + self.token))
        self.assertNotEqual(row["token_hash"], self.token)
        encoded = json.dumps(row)
        self.assertNotIn(self.token, encoded)
        self.assertNotIn(meal, encoded)
        self.assertEqual(
            row["properties"],
            {"duration_ms": 1400, "has_photo": True, "has_recommendation": False},
        )

    def test_sensitive_and_unknown_events_are_rejected(self):
        samples = [
            event("photo_uploaded", {"source": "camera", "accepted_count": 1}),
            event("message_sent", {"input": "text", "has_photo": False, "photo_count": 0, "text_length": "short", "from_welcome": True, "message": "I like paneer"}),
            event("shortcut_selected", {"shortcut": "decide", "title": "lemon rice"}),
            event("ai_response_failed", {"source": "server", "reason": "model"}),
            event("message_sent", {"input": "text", "has_photo": False, "photo_count": 2, "text_length": "short", "from_welcome": False}),
            event("session_started", {"returning": True, "first_visit": False}),
        ]
        for body in samples:
            self.inserted.clear()
            response = self.post(body)
            self.assertEqual(response.status_code, 400, body["event_name"])
            self.assertEqual(self.inserted, [])
            self.assertNotIn("paneer", json.dumps(response.get_json()))
            self.assertNotIn("lemon rice", json.dumps(response.get_json()))

    def test_session_return_flag_comes_from_the_server(self):
        with patch("app.session_flags_for_device", return_value={"first_visit": False, "returning": True}):
            response = self.post(event("session_started", {}))
        self.assertEqual(response.status_code, 204)
        self.assertEqual(
            self.inserted[0]["properties"],
            {"first_visit": False, "returning": True},
        )

    def test_photo_attached_is_accepted_without_a_submission(self):
        response = self.post(event("photo_attached", {"source": "library", "accepted_count": 2}))
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.inserted[0]["event_name"], "photo_attached")
        self.assertEqual(self.inserted[0]["properties"], {"source": "library", "accepted_count": 2})

    def test_over_limit_events_are_dropped_without_an_error_body(self):
        app_module.analytics_rate_limiter = ChatRateLimiter(
            device_limits=((3600, 1),),
            ip_limits=((3600, 10),),
            global_limits=((86400, 10),),
        )
        first = self.post(event("share_clicked", {"meal_type": "improvement"}))
        second = self.post(
            event(
                "share_clicked",
                {"meal_type": "complete_meal"},
                event_id="44444444-4444-4444-8444-444444444444",
            )
        )
        self.assertEqual(first.status_code, 204)
        self.assertEqual(second.status_code, 204)
        self.assertEqual(second.get_data(), b"")
        self.assertEqual(len(self.inserted), 1)

    def test_duplicate_event_id_is_success(self):
        with patch(
            "app.insert_product_event",
            side_effect=RuntimeError("duplicate key value violates unique constraint 23505"),
        ):
            response = self.post(event("recipe_opened", {"meal_type": "improvement"}))
        self.assertEqual(response.status_code, 204)

    def test_storage_failure_is_an_analytics_error(self):
        with patch("app.insert_product_event", side_effect=RuntimeError("supabase down")):
            response = self.post(event("recipe_opened", {"meal_type": "improvement"}))
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.get_json(), {"error": "analytics_unavailable"})

    def test_missing_or_invalid_device_token_is_rejected(self):
        missing = self.post(event("recipe_opened", {"meal_type": "improvement"}), auth=False)
        self.assertEqual(missing.status_code, 401)
        invalid = self.client.post(
            "/api/events",
            json=event("recipe_opened", {"meal_type": "improvement"}),
            headers={"Authorization": "Bearer not-a-token"},
        )
        self.assertEqual(invalid.status_code, 401)
        self.assertEqual(self.inserted, [])

    def test_oversized_payload_is_rejected_before_it_is_stored(self):
        response = self.client.post(
            "/api/events",
            data=b'{"text":"' + (b"a" * 3000) + b'"}',
            headers={
                "Authorization": "Bearer " + self.token,
                "Content-Type": "application/json",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.inserted, [])

    def test_events_preflight_matches_chat_and_stays_off_other_routes(self):
        allowed = self.client.options(
            "/api/events",
            headers={
                "Origin": "http://localhost:8081",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,authorization,x-lumo-session,x-lumo-platform",
            },
        )
        self.assertEqual(allowed.status_code, 204)
        self.assertEqual(allowed.headers["Access-Control-Allow-Origin"], "http://localhost:8081")
        allow_headers = allowed.headers["Access-Control-Allow-Headers"]
        self.assertIn("Authorization", allow_headers)
        self.assertIn("X-Lumo-Session", allow_headers)
        self.assertIn("X-Lumo-Platform", allow_headers)

        rejected = self.client.options("/api/events", headers={"Origin": "https://evil.example"})
        self.assertEqual(rejected.status_code, 403)
        self.assertNotIn("Access-Control-Allow-Origin", rejected.headers)

        posted = self.post(
            event("new_chat_started", {"had_messages": False, "turn_count": 0}),
            origin="http://localhost:8081",
        )
        self.assertEqual(posted.status_code, 204)
        self.assertEqual(posted.headers["Access-Control-Allow-Origin"], "http://localhost:8081")

        home = self.client.get("/", headers={"Origin": "http://localhost:8081"})
        self.assertNotIn("Access-Control-Allow-Origin", home.headers)

    def test_direct_record_rejects_message_content_and_clamps_a_skewed_clock(self):
        skewed = build_analytics_record(
            event(
                "message_sent",
                {
                    "input": "text",
                    "has_photo": False,
                    "photo_count": 0,
                    "text_length": "short",
                    "from_welcome": True,
                },
                occurred_at="2020-01-01T00:00:00+00:00",
            ),
            "cd" * 32,
            NOW,
        )
        self.assertEqual(skewed["occurred_at"], NOW.isoformat())
        self.assertNotIn("content", skewed["properties"])
        leaked = build_analytics_record(
            event("message_sent", {"input": "text", "text": "dal and rice"}),
            "cd" * 32,
            NOW,
        )
        self.assertIsNone(leaked)


class ChatFailureAnalyticsTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.token = token()
        self.session_id = SESSION_ID

    def headers(self, platform="ios"):
        headers = {
            "Authorization": "Bearer " + self.token,
            "Content-Type": "application/json",
            "X-Lumo-Session": self.session_id,
        }
        if platform:
            headers["X-Lumo-Platform"] = platform
        return headers

    def test_model_failure_is_recorded_without_delaying_or_leaking_the_message(self):
        gate = threading.Event()
        done = threading.Event()
        seen = []

        def block(row):
            seen.append(row)
            gate.wait(2)
            done.set()
            return True

        with patch("app.get_user_memory", return_value=None), patch(
            "app.request_claude_reply",
            side_effect=RuntimeError("down"),
        ), patch(
            "app.persist_product_event",
            side_effect=block,
        ):
            started = time.monotonic()
            response = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "secret breakfast poha"}]},
                headers=self.headers(),
            )
            elapsed = time.monotonic() - started
            self.assertLess(elapsed, 0.75)
            deadline = time.monotonic() + 1
            while not seen and time.monotonic() < deadline:
                time.sleep(0.01)
            gate.set()
            done.wait(1)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.get_json(), {"error": "Lumo could not reply."})
        self.assertEqual(seen[0]["properties"], {"source": "server", "reason": "model"})
        self.assertEqual(seen[0]["session_id"], self.session_id)
        self.assertEqual(seen[0]["token_hash"], parse_device_token_hash("Bearer " + self.token))
        encoded = json.dumps(seen[0])
        self.assertNotIn("poha", encoded)
        self.assertNotIn(self.token, encoded)

    def test_chat_without_a_platform_still_replies_and_skips_analytics(self):
        with patch("app.get_user_memory", return_value=None), patch(
            "app.request_claude_reply",
            side_effect=RuntimeError("down"),
        ), patch("app.persist_product_event") as persist:
            response = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "hello"}]},
                headers=self.headers(platform=None),
            )
            time.sleep(0.05)
        self.assertEqual(response.status_code, 502)
        persist.assert_not_called()

    def test_successful_chat_does_not_write_a_failure(self):
        with patch("app.get_user_memory", return_value=None), patch(
            "app.request_claude_reply",
            return_value={"text": "Oats with curd.", "chips": []},
        ), patch("app.persist_product_event") as persist:
            response = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "breakfast"}]},
                headers=self.headers(),
            )
            time.sleep(0.05)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["text"], "Oats with curd.")
        persist.assert_not_called()

    def test_rejected_photo_records_a_server_reason_without_the_image(self):
        seen = []
        with patch("app.persist_product_event", side_effect=lambda row: seen.append(row) or True):
            response = self.client.post(
                "/api/chat",
                json={
                    "messages": [
                        {
                            "role": "user",
                            "content": "what is in this",
                            "image": {"media_type": "text/plain", "data": "not-a-photo"},
                        }
                    ]
                },
                headers=self.headers(),
            )
            deadline = time.monotonic() + 1
            while not seen and time.monotonic() < deadline:
                time.sleep(0.01)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.get_json(), {"error": "That photo could not be used."})
        self.assertEqual(seen[0]["properties"], {"source": "server", "reason": "photo_rejected"})
        encoded = json.dumps(seen[0])
        self.assertNotIn("not-a-photo", encoded)
        self.assertNotIn("what is in this", encoded)


if __name__ == "__main__":
    unittest.main()
