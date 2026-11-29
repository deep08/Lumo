import json
import unittest

from app import parse_chat_response, web_behavior_text, web_chat_system


class SuggestionChipPromptTests(unittest.TestCase):
    def test_behavior_file_keeps_chips_out_of_text(self):
        text = web_behavior_text()
        self.assertIn("Do not list, restate, paraphrase, number, or join the chip labels in `text`.", text)
        self.assertIn("genuinely ambiguous", text)
        self.assertIn("Leave `chips` empty for open questions", text)

    def test_system_prompt_repeats_chip_rules_for_not_selected_entry(self):
        prompt = web_chat_system(None, "None yet.")
        self.assertIn("If Entry mode is Not selected, decide whether the user's intent is already clear.", prompt)
        self.assertIn("If their intent is genuinely ambiguous", prompt)
        self.assertIn("Do not list, restate, paraphrase, number, or join chip labels in text.", prompt)
        self.assertIn("Leave chips empty for open questions", prompt)
        self.assertNotIn(
            "Do not offer Make my meals healthier or Cook with my ingredients as chips. Do not add a follow-up question.",
            prompt.split("If their intent is genuinely ambiguous")[0],
        )

    def test_named_journey_still_follows_that_journey(self):
        prompt = web_chat_system("Make my meals healthier", "None yet.")
        self.assertIn("Entry mode: Make my meals healthier", prompt)
        self.assertIn("Do not list, restate, paraphrase, number, or join chip labels in text.", prompt)


class RecommendationTextPromptTests(unittest.TestCase):
    def test_behavior_file_keeps_card_benefit_out_of_text(self):
        text = web_behavior_text()
        self.assertIn("Put the nutritional benefit only in `meal_card.benefit`.", text)
        self.assertIn("Do not repeat the card’s benefit, title, preparation time, or recipe instructions in `text`.", text)
        self.assertIn("When there is no `meal_card`, a benefit may be explained naturally in `text`.", text)
        self.assertIn("Let's keep your usual poha and add a handful of peanuts.", text)

    def test_system_prompt_splits_text_and_card_for_both_levels(self):
        prompt = web_chat_system(None, "None yet.")
        self.assertIn("Put the nutritional benefit only in meal_card.benefit.", prompt)
        self.assertIn("Do not repeat the card title, benefit, time, or recipe in text.", prompt)
        self.assertIn("This split applies to both Level 1 and Level 2.", prompt)
        self.assertIn("When there is no meal_card, a benefit may be said in text.", prompt)


class SuggestionChipContractTests(unittest.TestCase):
    def test_parse_keeps_chips_and_omits_meal_card(self):
        raw = json.dumps(
            {
                "text": "What would you like help with?",
                "chips": ["Make my meals healthier", "Cook with my ingredients"],
            }
        )
        reply = parse_chat_response(raw)
        self.assertEqual(reply["text"], "What would you like help with?")
        self.assertEqual(
            reply["chips"],
            ["Make my meals healthier", "Cook with my ingredients"],
        )
        self.assertNotIn("meal_card", reply)

    def test_parse_keeps_complete_meal_chip_with_meal_card(self):
        raw = json.dumps(
            {
                "text": "Keep the dal, and add a little kheera on the side.",
                "chips": ["Make it a complete meal"],
                "meal_card": {
                    "type": "improvement",
                    "title": "Dal with cucumber",
                    "time": "15 mins",
                    "benefit": "Cucumber adds crunch without extra cooking.",
                    "recipe": {
                        "ingredients": ["dal", "cucumber", "salt"],
                        "steps": ["Cook the dal.", "Slice the cucumber.", "Serve together."],
                    },
                },
            }
        )
        reply = parse_chat_response(raw)
        self.assertEqual(reply["chips"], ["Make it a complete meal"])
        self.assertEqual(reply["meal_card"]["type"], "improvement")
        self.assertEqual(reply["meal_card"]["title"], "Dal with cucumber")


if __name__ == "__main__":
    unittest.main()
