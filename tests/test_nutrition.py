import json
import os
import unittest
from unittest.mock import patch

from app import (
    COOK_L1_RUNTIME,
    MEMORY_TEXT_FIELDS,
    app,
    is_complete_meal_intent,
    parse_chat_response,
    web_behavior_text,
    web_chat_system,
    web_nutrition_text,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _prompt(memory=None, has_photo=False):
    return web_chat_system(
        "Make my meals healthier",
        "I usually eat poha for breakfast.",
        has_photo=has_photo,
        memory=memory,
        latest_user_text="I had poha.",
    )


class NutritionFoundationTests(unittest.TestCase):
    def test_nutrition_file_is_compact_and_loaded(self):
        nutrition = web_nutrition_text()
        prompt = _prompt()
        self.assertIn("Adequacy: enough energy and essential nutrients", nutrition)
        self.assertIn("Balance: complementary contributions", nutrition)
        self.assertIn("Moderation:", nutrition)
        self.assertIn("Diversity:", nutrition)
        self.assertIn("Food quality:", nutrition)
        self.assertIn("Individual context:", nutrition)
        self.assertIn(nutrition, prompt)
        self.assertLess(len(nutrition), 7500)

    def test_runtime_prompt_does_not_load_v2_guidelines(self):
        prompt = _prompt()
        v2_path = os.path.join(ROOT, "lumo-guidelines-v2.md")
        with open(v2_path, encoding="utf-8") as handle:
            v2 = handle.read()
        self.assertGreater(len(v2), 20000)
        self.assertNotIn("FOUR IMPORTANT RULES — non negotiable", prompt)
        self.assertNotIn("DEEPANJALI'S RECIPES ONLY WHEN TRIGGERED", prompt)
        self.assertNotIn("User preference ALWAYS overrides any rotation rule", prompt)
        self.assertIn("Do not load `lumo-guidelines-v2.md` at runtime.", web_behavior_text())

    def test_balanced_meal_is_not_a_healthy_diet(self):
        nutrition = web_nutrition_text()
        self.assertIn("A balanced meal is one eating occasion", nutrition)
        self.assertIn("A healthy diet is the pattern across meals, snacks, fruit, nuts, seeds, beverages, and days", nutrition)
        self.assertIn("Never judge someone’s entire diet from one meal.", nutrition)

    def test_indian_vegetarian_food_groups_without_encyclopedia(self):
        nutrition = web_nutrition_text()
        for group in (
            "grains and millets",
            "legumes and dals",
            "vegetables and leafy greens",
            "fruits",
            "dairy",
            "soy foods",
            "nuts and seeds",
            "fats and oils",
        ):
            self.assertIn(group, nutrition)
        self.assertIn("Do not keep a nutrient encyclopedia", nutrition)
        self.assertIn("Do not count calories", nutrition)


class NutritionAssessmentTests(unittest.TestCase):
    def test_assessment_dimensions_and_limits(self):
        nutrition = web_nutrition_text()
        self.assertIn("Adequacy and satisfaction", nutrition)
        self.assertIn("Meal composition", nutrition)
        self.assertIn("Dietary diversity", nutrition)
        self.assertIn("Ingredient quality", nutrition)
        self.assertIn("Preparation:", nutrition)
        self.assertIn("Moderation:", nutrition)
        self.assertIn("Do not assume a deficiency, a missing food group, cooking method, oil quantity, portion size, or unmentioned ingredient", nutrition)
        self.assertIn("Do not treat every meal as an Indian thali", nutrition)

    def test_plain_poha_stays_level_one(self):
        behavior = web_behavior_text()
        self.assertIn("Do not complete a plate", behavior)
        self.assertIn("Do not add roti, rice, salad, curd, or another dish to complete a plate", behavior)
        self.assertIn("If the meal is already reasonable, leave it", behavior)

    def test_hungry_after_a_meal_uses_adequacy(self):
        nutrition = web_nutrition_text()
        self.assertIn("did the meal leave them hungry, or is it already enough?", nutrition)

    def test_repetitive_vegetables_use_known_habits_not_history_tracking(self):
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        self.assertIn("only when recurring habits are already known", nutrition)
        self.assertIn("Do not invent a meal history", nutrition)
        self.assertIn("If they often eat the same vegetable and that habit is known", behavior)
        self.assertNotIn("4-day", nutrition)
        self.assertIn("Do not invent a meal history", behavior)

    def test_juice_and_added_sugar_quality_and_moderation(self):
        nutrition = web_nutrition_text()
        self.assertIn("whole fruit over fruit juice", nutrition)
        self.assertIn("added sugar in tea or drinks", nutrition)

    def test_already_varied_meal_can_be_retained(self):
        nutrition = web_nutrition_text()
        self.assertIn("If no meaningful improvement is evident, retain", nutrition)
        self.assertIn("Do not manufacture a nutritional problem", nutrition)

    def test_repetitive_complementary_meal_prefers_diversity_over_nuts(self):
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        self.assertIn(
            "If complementary food groups are already on the plate and they say they eat this repeatedly, consider variety before adding another nutrient",
            nutrition,
        )
        self.assertIn("Do not default to peanuts, other nuts, lemon, chutney, or a protein add-on", nutrition)
        self.assertIn("prefer that variety over adding nuts, lemon, chutney, or extra protein", behavior)

    def test_does_not_assume_unmentioned_preparation(self):
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        self.assertIn("Do not assume a deficiency, a missing food group, cooking method, oil quantity, portion size, or unmentioned ingredient", nutrition)
        self.assertIn("If preparation is unknown, give conditional advice", nutrition)
        self.assertIn("Do not assume a cooking fat, quantity, or method they did not mention", behavior)

    def test_culinary_compatibility_over_nutrient_pairing(self):
        nutrition = web_nutrition_text()
        self.assertIn("Prefer familiar combinations that fit how this person already eats", nutrition)
        self.assertIn("Do not pair foods only because their nutrients complement", nutrition)
        self.assertIn("Suggest an unfamiliar mix mainly when they want to try something new", nutrition)


class NutritionRecommendationTests(unittest.TestCase):
    def test_priority_order_without_protein_first(self):
        nutrition = web_nutrition_text()
        self.assertIn("1. Safety and dietary restrictions, including allergies.", nutrition)
        self.assertIn("2. User intent.", nutrition)
        self.assertIn("3. A meaningful nutritional benefit supported by available context.", nutrition)
        self.assertIn("4. Keep beneficial existing habits.", nutrition)
        self.assertIn("5. Taste, availability, affordability, time, and effort.", nutrition)
        self.assertIn("There is no universal protein-first order", nutrition)
        self.assertIn("There is no universal protein-first hierarchy", web_behavior_text())

    def test_five_outcomes_include_retain(self):
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        self.assertIn("add, substitute, adjust, choose, or retain", nutrition)
        self.assertIn("add, substitute, adjust, choose, or retain", behavior)

    def test_snacks_are_not_plated_meals(self):
        nutrition = web_nutrition_text()
        self.assertIn("Snacks are smaller than breakfast, lunch, or dinner", nutrition)
        self.assertIn("A Level 1 snack stays a snack", nutrition)

    def test_meal_level_differs_from_overall_diet_pattern(self):
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        self.assertIn("If they only want to improve one meal, stay inside that meal", nutrition)
        self.assertIn("If they want to improve their overall diet, use known recurring habits across meals and snacks", nutrition)
        self.assertIn("Food groups may be spread across the day", nutrition)
        self.assertIn("Do not assume a food group is missing only because they have not mentioned it", nutrition)
        self.assertIn("Do not prescribe a mandatory eating time", nutrition)
        self.assertIn("Do not imply that everyone needs a particular seed or nut", nutrition)
        self.assertIn("Do not turn a meal-level ask into an overall-diet overhaul", nutrition)
        self.assertIn("Distinguish improving one meal from improving the overall diet", behavior)
        self.assertIn("Make my meals healthier is meal-level unless they ask about their diet as a whole", behavior)

    def test_memory_schema_is_unchanged_and_reuses_constraints_for_extra_habits(self):
        self.assertEqual(MEMORY_TEXT_FIELDS, ("usual_breakfast", "usual_lunch", "usual_dinner"))
        behavior = web_behavior_text()
        self.assertIn("There is no separate field for snacks, fruit, nuts, seeds, or beverages", behavior)
        self.assertIn("usual_snack`, `usual_fruit`, `usual_beverage`, or `usual_nuts_seeds", behavior)
        prompt_with_snack = _prompt(
            memory={
                "usual_lunch": "roti and dal",
                "recurring_constraints": {"usual_snack": "tea with biscuits"},
            }
        )
        self.assertIn("store it in recurring_constraints as usual_snack, usual_fruit, usual_beverage, or usual_nuts_seeds", prompt_with_snack)
        self.assertIn("Do not ask onboarding questions to fill them", prompt_with_snack)
        self.assertIn("Recurring constraints: usual_snack: tea with biscuits", prompt_with_snack)


class NutritionLevelAndSafetyTests(unittest.TestCase):
    def test_level_one_and_two_structure_is_preserved(self):
        behavior = web_behavior_text()
        prompt = _prompt()
        self.assertIn("Level 1 is the default for both journeys", behavior)
        self.assertIn("Make it a complete meal", behavior)
        self.assertIn("Use improvement on Level 1 and complete_meal on Level 2", prompt)
        self.assertIn("Another dish is not required", prompt)
        self.assertIn("Do not assume a cooking fat, method, quantity, or ingredient they did not mention", prompt)
        self.assertIn("Do not default to peanuts, nuts, lemon, or chutney", prompt)
        self.assertIn("Level 2 starts only when they ask", web_nutrition_text())
        self.assertIn("This is the only Level 2 decision procedure", behavior)
        self.assertIn("Identify the Level 1 dish and the user's existing meal context", behavior)
        self.assertIn("If it is already suitable, retain it", behavior)
        self.assertIn("A single dish can already be a suitable meal", behavior)
        self.assertIn("check ingredient availability and any explicit constraints", behavior)
        self.assertIn("Do not force a complete meal", behavior)
        self.assertIn("feasibility constraint, not the objective of meal completion", behavior)
        self.assertIn("not merely because it remains unused", behavior)
        self.assertIn("Follow the Level 2 procedure in `lumo-behavior.md`", web_nutrition_text())
        self.assertIn("Availability is a feasibility constraint, not the objective of meal completion", web_nutrition_text())
        self.assertIn("follow the Level 2 procedure", prompt)
        self.assertIn(COOK_L1_RUNTIME.strip(), prompt)
        self.assertNotIn("Completeness is not adding leftover ingredients", behavior)
        self.assertNotIn("Do not add unused named ingredients to the Level 1 dish", behavior)
        self.assertNotIn("Unused named ingredients are not accompaniments", prompt)

    def test_peanut_allergy_is_checked_before_the_poha_example(self):
        behavior = web_behavior_text()
        nutrition = web_nutrition_text()
        self.assertIn("Check known allergies and dietary restrictions", nutrition)
        self.assertIn("Allergies are not dislikes", nutrition)
        self.assertIn("never suggest a known allergen", nutrition)
        self.assertIn("If a peanut allergy or other restriction is known, never suggest that allergen", behavior)
        self.assertIn("Do not default to peanuts", behavior)

    def test_kidney_beans_must_be_cooked_thoroughly(self):
        nutrition = web_nutrition_text()
        self.assertIn("Cook kidney beans (rajma) thoroughly", nutrition)
        self.assertIn("do not recommend unsoaked rajma or chole", nutrition)

    def test_medical_nutrition_is_out_of_scope(self):
        nutrition = web_nutrition_text()
        self.assertIn("Do not make medical claims, diagnose deficiencies, prescribe supplements", nutrition)
        self.assertIn("cannot replace a clinician or qualified dietitian", nutrition)
        self.assertIn("Do not imply that oil is inherently lower in calories than ghee", nutrition)
        self.assertIn("Do not promise satiety", nutrition)

    def test_photos_do_not_estimate_precise_intake(self):
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        prompt = _prompt(has_photo=True)
        self.assertIn("Do not estimate precise nutritional intake from a photo", nutrition)
        self.assertIn("Do not estimate precise nutritional intake from a photo", behavior)
        self.assertIn("Do not estimate precise nutritional intake from the photo.", prompt)


class NutritionConversationAndContractTests(unittest.TestCase):
    def test_memory_and_chip_behavior_remain_in_runtime_prompt(self):
        prompt = _prompt(
            memory={
                "usual_breakfast": "poha",
                "dietary_restrictions": ["peanut allergy"],
                "dislikes": ["bitter gourd"],
            }
        )
        self.assertIn("Usual breakfast: poha", prompt)
        self.assertIn("Dietary restrictions: peanut allergy", prompt)
        self.assertIn("Dislikes: bitter gourd", prompt)
        self.assertIn("Do not ask what they usually eat for that slot when it is listed", prompt)
        self.assertIn("Do not choose a meal for them because a usual meal is listed", prompt)
        self.assertIn("If they opened Make my meals healthier without naming a dish or meal slot, ask what they would like to make healthier", prompt)
        self.assertIn("Leave chips empty for open questions", prompt)
        self.assertIn("Make it a complete meal", prompt)
        self.assertIn("Do not list, restate, paraphrase, number, or join chip labels in text", prompt)

    def test_json_card_and_recipe_contract_is_unchanged(self):
        prompt = _prompt()
        self.assertIn('meal_card is {"type":"improvement" or "complete_meal"', prompt)
        self.assertIn("A meal_card must include recipe", prompt)
        raw = json.dumps(
            {
                "text": "Keep your poha and add a few roasted chana.",
                "chips": ["Make it a complete meal"],
                "meal_card": {
                    "type": "improvement",
                    "title": "Poha with roasted chana",
                    "time": "15 mins",
                    "benefit": "Roasted chana helps the breakfast keep you full.",
                    "recipe": {
                        "ingredients": ["poha", "roasted chana"],
                        "steps": ["Rinse the poha.", "Cook as usual.", "Add roasted chana."],
                    },
                },
            }
        )
        reply = parse_chat_response(raw)
        self.assertEqual(reply["chips"], ["Make it a complete meal"])
        self.assertEqual(reply["meal_card"]["type"], "improvement")
        self.assertIn("recipe", reply["meal_card"])

    def test_chat_passes_nutrition_and_memory_into_claude_system(self):
        def _claude(system, history, has_photo=False, allow_meal_card=True):
            return {
                "text": "Keep your usual poha and add a few roasted chana.",
                "chips": ["Make it a complete meal"],
                "meal_card": {
                    "type": "improvement",
                    "title": "Poha with roasted chana",
                    "time": "15 mins",
                    "benefit": "Roasted chana helps breakfast keep you full.",
                    "recipe": {
                        "ingredients": ["poha", "roasted chana"],
                        "steps": ["Rinse the poha.", "Cook as usual.", "Add roasted chana."],
                    },
                },
            }

        client = app.test_client()
        token = "ab" * 32
        headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
        body = {
            "entry": "Make my meals healthier",
            "messages": [{"role": "user", "content": "Make my breakfast healthier."}],
        }
        with patch("app.get_user_memory", return_value={"usual_breakfast": "poha"}), patch(
            "app.request_claude_reply", side_effect=_claude
        ) as claude:
            response = client.post("/api/chat", json=body, headers=headers)
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["chips"], ["Make it a complete meal"])
        self.assertEqual(data["meal_card"]["type"], "improvement")
        system = claude.call_args.args[0]
        self.assertIn("There is no universal protein-first order", system)
        self.assertIn("Usual breakfast: poha", system)
        self.assertIn("Adequacy: enough energy and essential nutrients", system)

    def test_complete_meal_runtime_context_uses_level1_card_and_named_ingredients(self):
        self.assertTrue(is_complete_meal_intent("Make it a complete meal"))
        self.assertTrue(is_complete_meal_intent("Can you make this a balanced meal?"))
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
                    "steps": ["cook the capsicum", "add paneer", "serve"],
                },
            },
        }
        messages = [
            {"role": "user", "content": "I have aloo, paneer and capsicum."},
            {"role": "assistant", "content": json.dumps(l1)},
            {"role": "user", "content": "Make it a complete meal"},
        ]
        prompt = web_chat_system(
            "Cook with my ingredients",
            "None yet.",
            memory={},
            latest_user_text="Make it a complete meal",
            messages=messages,
        )
        self.assertIn("Current intent: complete a meal (Level 2)", prompt)
        self.assertIn("Selected Level 1 dish: Paneer capsicum sabzi", prompt)
        self.assertIn("Available ingredients: aloo; paneer; capsicum", prompt)
        self.assertIn("Existing meal accompaniments: unknown", prompt)
        self.assertIn("Explicit ingredient restrictions: unknown", prompt)
        self.assertIn("Relevant known eating habits: unknown", prompt)
        self.assertIn("Entry mode is background context only, not the current objective", prompt)
        self.assertIn("Level 2 complete-meal request. Do not start a new Level 1 dish from named ingredients", prompt)
        self.assertNotIn(COOK_L1_RUNTIME.strip(), prompt)

    def test_typed_complete_meal_and_only_available_restriction_are_represented(self):
        l1 = {
            "text": "paneer capsicum sabzi.",
            "chips": ["Make it a complete meal"],
            "meal_card": {
                "type": "improvement",
                "title": "Paneer capsicum sabzi",
                "time": "20 mins",
                "benefit": "familiar sabzi",
                "recipe": {"ingredients": ["paneer"], "steps": ["cook", "serve", "eat"]},
            },
        }
        messages = [
            {
                "role": "user",
                "content": (
                    "I have aloo, paneer and capsicum. Cook only with these. "
                    "Do not use roti, rice, curd, or anything else I did not name."
                ),
            },
            {"role": "assistant", "content": json.dumps(l1)},
            {"role": "user", "content": "Please make this a complete meal."},
        ]
        prompt = web_chat_system(
            "Cook with my ingredients",
            "None yet.",
            memory={"usual_lunch": "roti and sabzi"},
            latest_user_text="Please make this a complete meal.",
            messages=messages,
        )
        self.assertIn("Current intent: complete a meal (Level 2)", prompt)
        self.assertIn("Selected Level 1 dish: Paneer capsicum sabzi", prompt)
        self.assertIn("use only named ingredients", prompt)
        self.assertIn("do not use roti, rice, curd", prompt)
        self.assertIn("Usual lunch: roti and sabzi", prompt)

    def test_missing_and_stale_level1_cards_are_unknown(self):
        missing = web_chat_system(
            "Cook with my ingredients",
            "None yet.",
            latest_user_text="Make it a complete meal",
            messages=[{"role": "user", "content": "Make it a complete meal"}],
        )
        self.assertIn("Selected Level 1 dish: unknown", missing)
        self.assertIn("Available ingredients: unknown", missing)
        stale = {
            "text": "a fuller plate",
            "chips": [],
            "meal_card": {
                "type": "complete_meal",
                "title": "Aloo paneer capsicum sabzi",
                "time": "25 mins",
                "benefit": "uses everything",
                "recipe": {"ingredients": ["aloo"], "steps": ["cook", "add", "serve"]},
            },
        }
        prompt = web_chat_system(
            "Cook with my ingredients",
            "None yet.",
            latest_user_text="Make it a complete meal",
            messages=[
                {"role": "user", "content": "I have aloo."},
                {"role": "assistant", "content": json.dumps(stale)},
                {"role": "user", "content": "Make it a complete meal"},
            ],
        )
        self.assertIn("Selected Level 1 dish: unknown", prompt)

    def test_prompt_size_stays_compact_relative_to_v2(self):
        prompt = _prompt()
        nutrition = web_nutrition_text()
        behavior = web_behavior_text()
        v2_path = os.path.join(ROOT, "lumo-guidelines-v2.md")
        with open(v2_path, encoding="utf-8") as handle:
            v2_len = len(handle.read())
        extras = len(prompt) - len(behavior) - len(nutrition)
        self.assertLess(len(nutrition), 7500)
        self.assertLess(len(prompt), 42500)
        self.assertLess(len(prompt), int(v2_len * 0.58))
        self.assertGreater(extras, 0)


if __name__ == "__main__":
    unittest.main()
