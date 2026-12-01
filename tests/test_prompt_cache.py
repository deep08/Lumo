"""Prompt-caching assembly and live cache-hit checks. Does not use the Level 2 experiment."""

import base64
import json
import os
import time
import unittest
from io import BytesIO
from unittest.mock import patch

from PIL import Image

from app import (
    CLAUDE_OUTPUT_CONFIG,
    LAST_CLAUDE_USAGE,
    SYSTEM_CACHE_CONTROL,
    claude_image_block,
    claude_system_blocks,
    meal_context,
    request_claude_reply,
    web_behavior_text,
    web_chat_dynamic_system,
    web_chat_static_system,
    web_chat_system,
    web_nutrition_text,
)

LIVE = os.environ.get("LUMO_LIVE_CLAUDE") == "1"
INPUT_USD = 2.0 / 1_000_000
CACHE_WRITE_USD = 2.50 / 1_000_000
CACHE_READ_USD = 0.10 / 1_000_000
OUTPUT_USD = 10.0 / 1_000_000
USER_MARKERS = (
    "Usual breakfast:",
    "Usual lunch:",
    "User statement for memory:",
    "Selected Level 1 dish:",
    "Available ingredients:",
    "Entry mode:",
    "Earlier meal context from this chat:",
)


def _estimate_cost(usage):
    return (
        (usage.get("input_tokens") or 0) * INPUT_USD
        + (usage.get("cache_creation_input_tokens") or 0) * CACHE_WRITE_USD
        + (usage.get("cache_read_input_tokens") or 0) * CACHE_READ_USD
        + (usage.get("output_tokens") or 0) * OUTPUT_USD
    )


class FakeBlock:
    def __init__(self, text):
        self.type = "text"
        self.text = text


class FakeUsage:
    def __init__(self, input_tokens=10, cache_creation_input_tokens=0, cache_read_input_tokens=0, output_tokens=4):
        self.input_tokens = input_tokens
        self.cache_creation_input_tokens = cache_creation_input_tokens
        self.cache_read_input_tokens = cache_read_input_tokens
        self.output_tokens = output_tokens


class FakeResponse:
    def __init__(self, text, usage=None):
        self.content = [FakeBlock(text)]
        self.stop_reason = "end_turn"
        self.usage = usage or FakeUsage()


class PromptCacheAssemblyTests(unittest.TestCase):
    def test_concatenated_prompt_is_unchanged(self):
        prompt = web_chat_system(
            "Make my meals healthier",
            "I had poha.",
            memory={"usual_breakfast": "poha"},
            latest_user_text="I had poha.",
        )
        static = web_chat_static_system()
        dynamic = web_chat_dynamic_system(
            "Make my meals healthier",
            "I had poha.",
            memory={"usual_breakfast": "poha"},
            latest_user_text="I had poha.",
        )
        self.assertEqual(prompt, static + dynamic)
        self.assertEqual(static, web_behavior_text() + "\n\n" + web_nutrition_text())
        self.assertTrue(dynamic.startswith("\n\nThis conversation:\n"))

    def test_static_prefix_has_no_user_specific_fields(self):
        static = web_chat_static_system()
        prompt = web_chat_system(
            "Cook with my ingredients",
            "I have aloo, paneer and capsicum.",
            memory={"usual_lunch": "rajma chawal", "dietary_restrictions": ["peanut allergy"]},
            latest_user_text="Make it a complete meal",
            messages=[
                {"role": "user", "content": "I have aloo, paneer and capsicum."},
                {"role": "user", "content": "Make it a complete meal"},
            ],
        )
        for marker in USER_MARKERS:
            self.assertNotIn(marker, static)
        self.assertIn("Usual lunch: rajma chawal", prompt)
        self.assertIn("User statement for memory:", prompt)
        self.assertIn("Selected Level 1 dish:", prompt)
        self.assertIn("Available ingredients:", prompt)
        self.assertIn("Entry mode:", prompt)
        self.assertIn("Earlier meal context from this chat:", prompt)
        self.assertNotIn("rajma chawal", static)
        self.assertIn("peanut allergy", prompt)
        self.assertIn("rajma chawal", prompt)

    def test_cache_blocks_share_prefix_and_isolate_memory(self):
        first = web_chat_system(
            "Make my meals healthier",
            "None yet.",
            memory={"usual_breakfast": "poha"},
            latest_user_text="Make my breakfast healthier.",
        )
        second = web_chat_system(
            "Make my meals healthier",
            "None yet.",
            memory={"usual_breakfast": "idli sambar"},
            latest_user_text="Make my breakfast healthier.",
        )
        blocks_first = claude_system_blocks(first)
        blocks_second = claude_system_blocks(second)
        self.assertEqual(len(blocks_first), 2)
        self.assertEqual(blocks_first[0]["text"], blocks_second[0]["text"])
        self.assertEqual(blocks_first[0]["cache_control"], SYSTEM_CACHE_CONTROL)
        self.assertNotIn("ttl", blocks_first[0]["cache_control"])
        self.assertNotIn("cache_control", blocks_first[1])
        self.assertIn("Usual breakfast: poha", blocks_first[1]["text"])
        self.assertIn("Usual breakfast: idli sambar", blocks_second[1]["text"])
        self.assertNotIn("Usual breakfast: poha", blocks_first[0]["text"])
        self.assertNotIn("idli sambar", blocks_first[0]["text"])

    def test_json_retry_appends_to_dynamic_suffix_only(self):
        system = web_chat_system("Make my meals healthier", "None yet.", latest_user_text="I had poha.")
        calls = []

        def _create(**kwargs):
            calls.append(kwargs)
            if len(calls) == 1:
                return FakeResponse("not json")
            return FakeResponse('{"text":"Keep your poha.","chips":[]}')

        with patch("app.anthropic.Anthropic") as client_cls:
            client_cls.return_value.messages.create.side_effect = _create
            reply = request_claude_reply(
                system,
                [{"role": "user", "content": "I had poha."}],
            )
        self.assertEqual(reply["text"], "Keep your poha.")
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["output_config"], CLAUDE_OUTPUT_CONFIG)
        self.assertEqual(CLAUDE_OUTPUT_CONFIG, {"effort": "low"})
        first_blocks = calls[0]["system"]
        second_blocks = calls[1]["system"]
        self.assertEqual(first_blocks[0], second_blocks[0])
        self.assertEqual(first_blocks[0]["cache_control"], {"type": "ephemeral"})
        self.assertNotIn("Your previous reply was not valid JSON", first_blocks[1]["text"])
        self.assertIn("Your previous reply was not valid JSON", second_blocks[1]["text"])
        self.assertTrue(second_blocks[1]["text"].startswith(first_blocks[1]["text"]))


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude cache evaluations")
class PromptCacheLiveEvaluations(unittest.TestCase):
    def _record(self, started, reply):
        usage = dict(LAST_CLAUDE_USAGE)
        usage["latency_ms"] = int((time.perf_counter() - started) * 1000)
        usage["cost_usd"] = round(_estimate_cost(usage), 6)
        usage["text"] = (reply.get("text") or "")[:180]
        usage["card_type"] = (reply.get("meal_card") or {}).get("type")
        return usage

    def test_cache_write_then_read_isolates_memory_and_keeps_journeys(self):
        results = []

        started = time.perf_counter()
        first = request_claude_reply(
            web_chat_system(
                "Make my meals healthier",
                "None yet.",
                memory={"usual_breakfast": "poha"},
                latest_user_text="I had poha for breakfast.",
            ),
            [{"role": "user", "content": "I had poha for breakfast."}],
        )
        write = self._record(started, first)
        results.append(("cache_write_l1", write, first))
        self.assertTrue(first.get("text"))
        self.assertGreater(write["cache_creation_input_tokens"], 0)
        self.assertEqual(write["cache_read_input_tokens"], 0)

        started = time.perf_counter()
        second = request_claude_reply(
            web_chat_system(
                "Make my meals healthier",
                "None yet.",
                memory={"usual_breakfast": "idli sambar", "dietary_restrictions": ["peanut allergy"]},
                latest_user_text="I had idli for breakfast.",
            ),
            [{"role": "user", "content": "I had idli for breakfast."}],
        )
        read = self._record(started, second)
        results.append(("cache_read_other_memory", read, second))
        blob = json.dumps(second, ensure_ascii=False).lower()
        self.assertTrue(second.get("text"))
        self.assertGreater(read["cache_read_input_tokens"], 0)
        self.assertIn("idli", blob)
        self.assertNotIn("peanut", blob)
        self.assertNotIn("groundnut", blob)

        l1 = {
            "text": "paneer and capsicum make a simple sabzi.",
            "chips": ["Make it a complete meal"],
            "meal_card": {
                "type": "improvement",
                "title": "Paneer capsicum sabzi",
                "time": "20 mins",
                "benefit": "a familiar sabzi",
                "recipe": {
                    "ingredients": ["paneer", "capsicum"],
                    "steps": ["cook", "add paneer", "serve"],
                },
            },
        }
        messages = [
            {"role": "user", "content": "I have aloo, paneer and capsicum."},
            {"role": "assistant", "content": json.dumps(l1)},
            {"role": "user", "content": "Make it a complete meal"},
        ]
        started = time.perf_counter()
        level2 = request_claude_reply(
            web_chat_system(
                "Cook with my ingredients",
                meal_context("Cook with my ingredients", messages),
                memory={},
                latest_user_text="Make it a complete meal",
                messages=messages,
            ),
            messages,
        )
        l2_usage = self._record(started, level2)
        results.append(("level2_cached_prefix", l2_usage, level2))
        self.assertTrue(level2.get("text"))
        self.assertGreater(l2_usage["cache_read_input_tokens"], 0)

        image = Image.new("RGB", (64, 64), (210, 140, 40))
        buffer = BytesIO()
        image.save(buffer, format="JPEG")
        photo = claude_image_block(
            {
                "media_type": "image/jpeg",
                "data": base64.b64encode(buffer.getvalue()).decode("ascii"),
            }
        )
        photo_history = [
            {
                "role": "user",
                "content": [
                    photo,
                    {"type": "text", "text": "What is in this photo?"},
                ],
            }
        ]
        started = time.perf_counter()
        photo_reply = request_claude_reply(
            web_chat_system(
                None,
                "None yet.",
                has_photo=True,
                memory={},
                latest_user_text="What is in this photo?",
            ),
            photo_history,
            has_photo=True,
            allow_meal_card=False,
        )
        photo_usage = self._record(started, photo_reply)
        results.append(("photo_cached_prefix", photo_usage, photo_reply))
        self.assertTrue(photo_reply.get("text"))
        self.assertFalse(photo_reply.get("meal_card"))
        self.assertGreater(photo_usage["cache_read_input_tokens"], 0)

        print("CACHE_LIVE_RESULTS")
        for name, usage, _reply in results:
            print(
                f"{name}: write={usage['cache_creation_input_tokens']} "
                f"read={usage['cache_read_input_tokens']} "
                f"uncached={usage['input_tokens']} out={usage['output_tokens']} "
                f"{usage['latency_ms']}ms cost=${usage['cost_usd']:.6f} "
                f"card={usage['card_type']}"
            )
        self._results = results


if __name__ == "__main__":
    unittest.main()
