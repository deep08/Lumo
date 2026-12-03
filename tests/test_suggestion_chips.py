import json
import unittest

from app import parse_chat_response, web_behavior_text, web_chat_system


class SuggestionChipPromptTests(unittest.TestCase):
    def test_behavior_file_keeps_chips_out_of_text(self):
        text = web_behavior_text()
        self.assertIn("Do not list, restate, paraphrase, number, or join the chip labels in `text`.", text)
        self.assertIn("Which meal are you deciding on?", text)
        self.assertIn("Leave `chips` empty for open questions", text)
        self.assertIn("Never ask them to choose between Make my meals healthier and Cook with my ingredients.", text)

    def test_system_prompt_asks_meal_type_when_deciding_what_to_eat(self):
        prompt = web_chat_system(None, "None yet.")
        self.assertIn("Never offer Make my meals healthier or Cook with my ingredients as chips.", prompt)
        self.assertIn('ask exactly "Which meal are you deciding on?"', prompt)
        self.assertIn("Put only Breakfast, Lunch, Dinner, and Snack in chips.", prompt)
        self.assertIn("If they already named the meal, do not ask which meal they are deciding on.", prompt)
        self.assertIn("Do not list, restate, paraphrase, number, or join chip labels in text.", prompt)
        self.assertIn("Leave chips empty for open questions", prompt)

    def test_named_journey_still_follows_that_journey(self):
        prompt = web_chat_system("Make my meals healthier", "None yet.")
        self.assertIn("Entry mode: Make my meals healthier", prompt)
        self.assertIn("Do not list, restate, paraphrase, number, or join chip labels in text.", prompt)
        self.assertIn('ask exactly: “What would you like to make healthier?”', web_behavior_text())
        self.assertIn("Do not put Breakfast, Lunch, or Dinner in chips", web_behavior_text())
        self.assertIn("If they have not named a dish or meal, ask what they would like to make healthier", prompt)


class ImproveJourneyOpenerPromptTests(unittest.TestCase):
    def test_behavior_asks_open_ended_healthier_question(self):
        text = web_behavior_text()
        self.assertIn("What would you like to make healthier?", text)
        self.assertIn("Do not put Breakfast, Lunch, or Dinner in chips", text)
        self.assertIn("Do not choose a saved usual meal for them", text)
        self.assertIn("If they named a dish, recommend one small improvement", text)
        self.assertIn("If they named breakfast, lunch, or dinner, use the usual meal saved for that slot", text)
        self.assertIn("If that usual meal is not known, ask what they usually eat for it", text)
        self.assertIn("If they already named the dish or meal and enough is known, do not ask again", text)
        self.assertIn("A named dish, or a named meal slot with a saved usual meal, is enough", text)
        self.assertIn("Do not ask what they usually put in it first", text)
        self.assertNotIn("What do you usually eat for breakfast, lunch, or dinner?", text)
        self.assertIn("Which meal are you deciding on?", text)

    def test_runtime_memory_does_not_auto_select_a_meal(self):
        prompt = web_chat_system(
            "Make my meals healthier",
            "None yet.",
            memory={"usual_breakfast": "poha", "usual_lunch": "rajma chawal"},
        )
        self.assertIn("Do not choose a meal for them because a usual meal is listed", prompt)
        self.assertIn("If they opened Make my meals healthier without naming a dish or meal slot, ask what they would like to make healthier", prompt)
        self.assertIn("Do not improve a saved usual meal yet", prompt)
        self.assertIn("If they named breakfast, lunch, or dinner and that usual meal is listed, use it as the meal they already eat", prompt)
        self.assertNotIn("Use a listed usual meal as the meal they already eat", prompt)


class IntentRecognitionPromptTests(unittest.TestCase):
    def test_behavior_distinguishes_food_statements_from_requests(self):
        text = web_behavior_text()
        self.assertIn("A statement about food, a usual habit, or available ingredients is not, by itself, a request", text)
        self.assertIn("Do not generate a nutritional recommendation only because they mentioned food", text)
        self.assertIn("If intent is genuinely unclear, ask one short clarifying question", text)
        self.assertIn("`Make it healthier`, `Try something different`, and `Check if it's balanced`", text)
        self.assertIn("Those labels are an example for that case, not a required set for every statement", text)
        self.assertIn("If they are answering a question already asked, choosing an Inform action chip, or only sharing a lasting habit for memory, do not restart intent discovery", text)
        self.assertIn("Level 1 is the default for both journeys once they want help with a meal", text)
        self.assertIn("Naming a usual meal is not, by itself, Make my meals healthier", text)

    def test_runtime_prompt_asks_when_intent_is_unclear(self):
        prompt = web_chat_system(None, "None yet.")
        self.assertIn("A food statement or usual habit is not, by itself, a request", prompt)
        self.assertIn("If intent is unclear, ask one short clarifying question with at most three fitting chips and omit meal_card", prompt)
        self.assertIn("chips may be Make it healthier, Try something different, and Check if it's balanced", prompt)
        self.assertIn("Those labels are an example, not a required set for every statement", prompt)
        self.assertIn("When the mode is Act and enough is known, recommend one practical meal immediately", prompt)

    def test_established_entry_intent_proceeds_without_rediscovery(self):
        prompt = web_chat_system("Make my meals healthier", "I usually eat rajma chawal for lunch.")
        self.assertIn("Entry mode: Make my meals healthier", prompt)
        self.assertIn("If intent is already established, including Entry mode Make my meals healthier or Cook with my ingredients, or they are answering a question already asked, proceed", prompt)
        self.assertIn("Do not restart intent discovery to remember a usual meal", prompt)


class ResponseModePromptTests(unittest.TestCase):
    def test_behavior_defines_inform_guide_and_act(self):
        text = web_behavior_text()
        self.assertIn("Choose one internal mode for this reply. These are not UI states and not a required sequence.", text)
        self.assertIn("**Inform** — They asked a factual question or need a clarification.", text)
        self.assertIn("For a broader nutritional question, one optional action chip is allowed", text)
        self.assertIn("Narrow facts, such as soak time or cooking time, get no chip", text)
        self.assertIn("For an Inform action chip, `text` is the factual answer, not a question.", text)
        self.assertIn("An Inform answer may include one optional action chip", text)
        self.assertIn("**Guide** — They want to try a food, improve a habit, or decide what to eat", text)
        self.assertIn("**Act** — Intent is clear and enough is known.", text)
        self.assertIn("Include `meal_card` only when it adds practical value", text)
        self.assertIn("If they change topic or intent, follow the new ask.", text)
        self.assertIn("prefer one practical starting point over several generic options", text)
        self.assertIn("If they asked a factual food question, Inform: answer it and stop.", text)
        self.assertIn("An Act meal recommendation includes one `meal_card` when the card adds practical value.", text)

    def test_runtime_prompt_uses_modes_instead_of_forced_generic_advice(self):
        prompt = web_chat_system(None, "None yet.")
        self.assertIn("Choose Inform, Guide, or Act.", prompt)
        self.assertIn("If they asked a factual question, Inform and stop: no card and no follow-up question.", prompt)
        self.assertIn("If they asked a factual food question, answer it and stop. Do not force everyday changes, a card, a follow-up question, or a journey.", prompt)
        self.assertIn("A broader nutritional question may include one optional action chip", prompt)
        self.assertIn("An Inform action chip does not require a clarifying question", prompt)
        self.assertIn("Use a meal_card only when Act needs preparation, a recipe, or sharing.", prompt)
        self.assertNotIn("Give one or two small everyday changes when that is the ask, then stop.", prompt)


class RecommendationTextPromptTests(unittest.TestCase):
    def test_behavior_file_keeps_card_benefit_out_of_text(self):
        text = web_behavior_text()
        self.assertIn("Put the nutritional benefit only in `meal_card.benefit`.", text)
        self.assertIn("Do not repeat the card’s benefit, title, preparation time, or recipe instructions in `text`.", text)
        self.assertIn("When there is no `meal_card`, a benefit may be explained naturally in `text`.", text)
        self.assertIn("Let's keep your usual poha and cook it until it is fluffy.", text)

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

    def test_parse_keeps_inform_action_chip_without_a_question_or_card(self):
        raw = json.dumps(
            {
                "text": "A healthy diet is the pattern across meals and days, not one plate.",
                "chips": ["Check my usual diet"],
            }
        )
        reply = parse_chat_response(raw)
        self.assertEqual(reply["chips"], ["Check my usual diet"])
        self.assertNotIn("meal_card", reply)
        self.assertNotIn("?", reply["text"])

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
