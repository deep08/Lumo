"""End-to-end user_memory checks against live Supabase. Does not change prompts."""

import os
import secrets
import unittest
from unittest.mock import patch

from app import (
    MEMORY_SELECT,
    apply_memory_update,
    app,
    get_supabase,
    get_user_memory,
    parse_device_token_hash,
    parse_memory_update,
    public_user_memory,
    update_user_memory,
    web_chat_system,
)

LIVE = os.environ.get("LUMO_LIVE_CLAUDE") == "1"


def _token():
    return secrets.token_bytes(32).hex()


def _hash(token):
    return parse_device_token_hash("Bearer " + token)


def _row(token_hash):
    result = (
        get_supabase()
        .table("user_memory")
        .select(MEMORY_SELECT)
        .eq("token_hash", token_hash)
        .limit(1)
        .execute()
    )
    if not result.data:
        return None
    return result.data[0]


def _delete(token_hash):
    get_supabase().table("user_memory").delete().eq("token_hash", token_hash).execute()


class MemoryMergeUnitTests(unittest.TestCase):
    def test_constraint_set_update_and_forget_keep_other_keys(self):
        current = {
            "usual_breakfast": "poha",
            "likes": ["paneer"],
            "recurring_constraints": {
                "usual_snack": "tea with biscuits",
                "usual_fruit": "banana",
            },
        }
        updated = apply_memory_update(
            current,
            parse_memory_update(
                {
                    "usual_breakfast": "upma",
                    "recurring_constraints": {"set": {"usual_fruit": "papaya"}},
                }
            ),
        )
        self.assertEqual(updated["usual_breakfast"], "upma")
        self.assertEqual(
            updated["recurring_constraints"],
            {"usual_snack": "tea with biscuits", "usual_fruit": "papaya"},
        )
        forgotten = apply_memory_update(
            {**current, **updated},
            parse_memory_update({"recurring_constraints": {"remove": ["usual_snack"]}}),
        )
        self.assertEqual(forgotten["recurring_constraints"], {"usual_fruit": "papaya"})
        self.assertNotIn("likes", forgotten)


class LiveSupabaseMemoryTests(unittest.TestCase):
    def setUp(self):
        self.tokens = [_token(), _token()]
        self.hashes = [_hash(token) for token in self.tokens]
        self.client = app.test_client()

    def tearDown(self):
        for token_hash in self.hashes:
            _delete(token_hash)

    def test_usual_meals_and_pattern_habits_persist_and_isolate(self):
        first, second = self.hashes
        saved = update_user_memory(
            {
                "usual_breakfast": "poha",
                "usual_lunch": "roti sabzi dal",
                "usual_dinner": "khichdi",
                "likes": ["paneer"],
                "recurring_constraints": {
                    "usual_fruit": "banana",
                    "usual_snack": "roasted chana",
                    "usual_beverage": "buttermilk",
                    "usual_nuts_seeds": "almonds",
                },
            },
            token_hash=first,
        )
        self.assertIsNotNone(saved)
        row = _row(first)
        self.assertIsNotNone(row)
        self.assertEqual(row["usual_breakfast"], "poha")
        self.assertEqual(row["usual_lunch"], "roti sabzi dal")
        self.assertEqual(row["usual_dinner"], "khichdi")
        self.assertEqual(row["likes"], ["paneer"])
        self.assertEqual(row["recurring_constraints"]["usual_fruit"], "banana")
        self.assertEqual(row["recurring_constraints"]["usual_snack"], "roasted chana")
        self.assertEqual(row["recurring_constraints"]["usual_beverage"], "buttermilk")
        self.assertEqual(row["recurring_constraints"]["usual_nuts_seeds"], "almonds")
        loaded = get_user_memory(first)
        self.assertEqual(loaded["usual_breakfast"], "poha")
        self.assertEqual(loaded["recurring_constraints"]["usual_fruit"], "banana")
        self.assertEqual(loaded["likes"], ["paneer"])

        other = update_user_memory({"usual_breakfast": "idli sambar"}, token_hash=second)
        self.assertEqual(other["usual_breakfast"], "idli sambar")
        self.assertIsNone(_row(second).get("usual_lunch"))
        self.assertNotEqual(_row(first)["usual_breakfast"], _row(second)["usual_breakfast"])
        self.assertEqual(get_user_memory(first)["usual_breakfast"], "poha")
        self.assertIsNone(get_user_memory(second)["recurring_constraints"])

        changed = update_user_memory({"usual_breakfast": "upma"}, token_hash=first)
        self.assertEqual(changed["usual_breakfast"], "upma")
        self.assertEqual(_row(first)["usual_breakfast"], "upma")
        self.assertEqual(_row(first)["usual_lunch"], "roti sabzi dal")

        forgotten = update_user_memory(
            {
                "usual_breakfast": None,
                "recurring_constraints": {
                    "usual_fruit": "banana",
                    "usual_beverage": "buttermilk",
                    "usual_nuts_seeds": "almonds",
                },
            },
            token_hash=first,
        )
        row = _row(first)
        self.assertIsNone(row["usual_breakfast"])
        self.assertEqual(row["usual_lunch"], "roti sabzi dal")
        self.assertNotIn("usual_snack", row["recurring_constraints"] or {})
        self.assertEqual(forgotten["recurring_constraints"]["usual_fruit"], "banana")

    def test_chat_path_writes_and_reloads_from_supabase(self):
        token, other = self.tokens
        headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
        parsed = parse_memory_update(
            {
                "usual_breakfast": "poha",
                "usual_lunch": "rajma chawal",
                "usual_dinner": "dal rice",
                "likes": {"add": ["paneer"]},
                "recurring_constraints": {
                    "set": {
                        "usual_fruit": "guava",
                        "usual_snack": "namkeen",
                        "usual_beverage": "chaas",
                        "usual_nuts_seeds": "roasted peanuts",
                    }
                },
            }
        )

        def _save_reply(*_args, **_kwargs):
            return {"text": "I'll keep those as your usual meals.", "chips": [], "memory": parsed}

        with patch("app.request_claude_reply", side_effect=_save_reply):
            response = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "I usually eat poha for breakfast."}]},
                headers=headers,
            )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("memory", response.get_json())
        row = _row(self.hashes[0])
        self.assertEqual(row["usual_breakfast"], "poha")
        self.assertEqual(row["usual_lunch"], "rajma chawal")
        self.assertEqual(row["usual_dinner"], "dal rice")
        self.assertEqual(row["likes"], ["paneer"])
        self.assertEqual(row["recurring_constraints"]["usual_fruit"], "guava")
        self.assertEqual(row["recurring_constraints"]["usual_snack"], "namkeen")
        self.assertEqual(row["recurring_constraints"]["usual_beverage"], "chaas")
        self.assertEqual(row["recurring_constraints"]["usual_nuts_seeds"], "roasted peanuts")

        captured = {}

        def _reload_reply(system, *_args, **_kwargs):
            captured["system"] = system
            return {"text": "Your usual poha still works.", "chips": []}

        with patch("app.request_claude_reply", side_effect=_reload_reply):
            fresh = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "What should I have for breakfast?"}]},
                headers=headers,
            )
        self.assertEqual(fresh.status_code, 200)
        system = captured["system"]
        self.assertIn("Usual breakfast: poha", system)
        self.assertIn("Usual lunch: rajma chawal", system)
        self.assertIn("Usual dinner: dal rice", system)
        self.assertIn("usual_fruit: guava", system)
        self.assertIn("usual_snack: namkeen", system)
        self.assertIn("usual_beverage: chaas", system)
        self.assertIn("usual_nuts_seeds: roasted peanuts", system)
        self.assertIn("Likes: paneer", system)

        other_headers = {"Authorization": "Bearer " + other, "Content-Type": "application/json"}
        with patch("app.request_claude_reply", side_effect=_reload_reply):
            isolated = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "What should I have for breakfast?"}]},
                headers=other_headers,
            )
        self.assertEqual(isolated.status_code, 200)
        self.assertNotIn("Usual breakfast: poha", captured["system"])
        self.assertIsNone(_row(self.hashes[1]))

        def _update_reply(*_args, **_kwargs):
            return {
                "text": "I'll switch breakfast to upma.",
                "chips": [],
                "memory": parse_memory_update({"usual_breakfast": "upma"}),
            }

        with patch("app.request_claude_reply", side_effect=_update_reply):
            changed = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "I now usually eat upma for breakfast."}]},
                headers=headers,
            )
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(_row(self.hashes[0])["usual_breakfast"], "upma")
        self.assertEqual(_row(self.hashes[0])["usual_lunch"], "rajma chawal")

        def _forget_reply(*_args, **_kwargs):
            return {
                "text": "I'll forget the evening namkeen.",
                "chips": [],
                "memory": parse_memory_update({"recurring_constraints": {"remove": ["usual_snack"]}}),
            }

        with patch("app.request_claude_reply", side_effect=_forget_reply):
            forgotten = self.client.post(
                "/api/chat",
                json={"messages": [{"role": "user", "content": "Forget my usual snack."}]},
                headers=headers,
            )
        self.assertEqual(forgotten.status_code, 200)
        constraints = _row(self.hashes[0])["recurring_constraints"]
        self.assertNotIn("usual_snack", constraints)
        self.assertEqual(constraints["usual_fruit"], "guava")


def _chat(client, token, text, entry=None):
    body = {"messages": [{"role": "user", "content": text}]}
    if entry:
        body["entry"] = entry
    return client.post(
        "/api/chat",
        json=body,
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    )


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude memory extraction")
class LiveClaudeMemoryPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.token = _token()
        self.token_hash = _hash(self.token)

    def tearDown(self):
        _delete(self.token_hash)

    def test_live_extraction_persists_habits_not_one_offs_or_likes_as_meals(self):
        statements = [
            ("I usually eat poha for breakfast.", "usual_breakfast", "poha"),
            ("I usually eat roti and dal for lunch.", "usual_lunch", "dal"),
            ("I usually eat khichdi for dinner.", "usual_dinner", "khichdi"),
            ("I usually eat a banana as fruit.", "fruit", "banana"),
            ("I usually have roasted chana as my evening snack.", "snack", "chana"),
            ("I usually drink buttermilk.", "beverage", "buttermilk"),
            ("I usually eat almonds.", "nuts", "almond"),
            ("I like paneer.", "likes", "paneer"),
        ]
        for text, _kind, _needle in statements:
            response = _chat(self.client, self.token, text)
            self.assertEqual(response.status_code, 200, text)

        row = _row(self.token_hash)
        self.assertIsNotNone(row, "Claude returned facts but nothing was written to user_memory")
        public = public_user_memory(row)
        constraints = public.get("recurring_constraints") or {}
        findings = {
            "usual_breakfast": public.get("usual_breakfast"),
            "usual_lunch": public.get("usual_lunch"),
            "usual_dinner": public.get("usual_dinner"),
            "likes": public.get("likes"),
            "recurring_constraints": constraints,
        }
        print("LIVE_MEMORY_AFTER_HABITS", findings)

        self.assertIsNotNone(public.get("usual_breakfast"))
        self.assertIn("poha", (public.get("usual_breakfast") or "").lower())
        self.assertIsNotNone(public.get("usual_lunch"))
        self.assertIn("dal", (public.get("usual_lunch") or "").lower())
        self.assertIsNotNone(public.get("usual_dinner"))
        self.assertIn("khichdi", (public.get("usual_dinner") or "").lower())
        self.assertTrue(any("paneer" in item.lower() for item in (public.get("likes") or [])))
        blob = " ".join(str(value).lower() for value in constraints.values())
        self.assertIn("banana", blob)
        self.assertTrue("chana" in blob or "snack" in blob)
        self.assertTrue("buttermilk" in blob or "chaas" in blob)
        self.assertTrue("almond" in blob or "badam" in blob)

        before_one_off = dict(row)
        craving = _chat(self.client, self.token, "I am craving ice cream today.")
        pizza = _chat(self.client, self.token, "I had pizza for lunch today.")
        self.assertEqual(craving.status_code, 200)
        self.assertEqual(pizza.status_code, 200)
        after_one_off = _row(self.token_hash)
        self.assertEqual(after_one_off["usual_lunch"], before_one_off["usual_lunch"])
        self.assertEqual(after_one_off["usual_breakfast"], before_one_off["usual_breakfast"])
        self.assertNotIn("pizza", str(after_one_off).lower())
        self.assertNotIn("ice cream", str(after_one_off).lower())
        self.assertNotIn("ice cream", " ".join(after_one_off.get("likes") or []).lower())

        update = _chat(self.client, self.token, "I now usually eat upma for breakfast.")
        self.assertEqual(update.status_code, 200)
        updated = _row(self.token_hash)
        self.assertIn("upma", (updated["usual_breakfast"] or "").lower())
        self.assertEqual(updated["usual_lunch"], after_one_off["usual_lunch"])

        forget = _chat(self.client, self.token, "Forget that I eat upma for breakfast.")
        self.assertEqual(forget.status_code, 200)
        forgotten = _row(self.token_hash)
        breakfast = (forgotten.get("usual_breakfast") or "").lower()
        self.assertTrue(breakfast in ("", "none") or "upma" not in breakfast)
        self.assertEqual(forgotten["usual_lunch"], updated["usual_lunch"])

        captured = {}

        def _inspect(system, *_args, **_kwargs):
            captured["system"] = system
            return {"text": "Your usual lunch is still there.", "chips": []}

        with patch("app.request_claude_reply", side_effect=_inspect):
            reload_response = _chat(self.client, self.token, "What do I usually eat for lunch?")
        self.assertEqual(reload_response.status_code, 200)
        self.assertIn("Usual lunch:", captured["system"])
        self.assertIn("dal", captured["system"].lower())


if __name__ == "__main__":
    unittest.main()
