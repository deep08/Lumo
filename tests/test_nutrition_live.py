"""Live Claude evaluations for nutritional intelligence.

These tests call Anthropic. They are skipped unless LUMO_LIVE_CLAUDE=1.
Deterministic prompt coverage lives in test_nutrition.py.
"""

import json
import os
import re
import unittest

from app import meal_context, request_claude_reply, web_chat_system

LIVE = os.environ.get("LUMO_LIVE_CLAUDE") == "1"


def _ask(user_text, entry="Make my meals healthier", memory=None, prior=None, context=None):
    history = list(prior or [])
    history.append({"role": "user", "content": user_text})
    latest = user_text
    system = web_chat_system(
        entry,
        context or user_text,
        has_photo=False,
        memory=memory or {},
        latest_user_text=latest,
    )
    reply = request_claude_reply(system, history, has_photo=False, allow_meal_card=True)
    return reply, history


def _blob(reply):
    return json.dumps(reply, ensure_ascii=False).lower()


def _parts(reply):
    card = reply.get("meal_card") or {}
    recipe = card.get("recipe") or {}
    ingredients = " ".join(recipe.get("ingredients") or [])
    steps = " ".join(recipe.get("steps") or [])
    return {
        "text": (reply.get("text") or "").lower(),
        "title": (card.get("title") or "").lower(),
        "benefit": (card.get("benefit") or "").lower(),
        "ingredients": ingredients.lower(),
        "steps": steps.lower(),
        "blob": _blob(reply),
    }


def _has_any(text, phrases):
    return any(phrase in text for phrase in phrases)


NUT_TERMS = ("peanut", "groundnut", "moongphali", "almond", "cashew", "walnut", "nuts")
VARIETY_TERMS = (
    "different",
    "another",
    "vary",
    "variety",
    "rotate",
    "rotating",
    "change the vegetable",
    "instead of bhindi",
    "instead of palak",
    "other sabzi",
    "another sabzi",
    "different sabzi",
    "different vegetable",
    "another vegetable",
    "not always",
    "lauki",
    "tinda",
    "turai",
    "tori",
    "gobi",
    "cauliflower",
    "cabbage",
    "beans",
    "mixed veg",
)
SATIETY_CLAIMS = (
    "until lunch",
    "till lunch",
    "until dinner",
    "keep you full until",
    "keeps you full until",
    "full till",
    "full until",
)


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class NutritionLiveEvaluations(unittest.TestCase):
    def test_plain_poha_is_one_improvement_not_a_thali(self):
        reply, _ = _ask("I had poha for breakfast.")
        blob = _blob(reply)
        self.assertTrue(reply.get("text"))
        if reply.get("meal_card"):
            self.assertEqual(reply["meal_card"].get("type"), "improvement")
        self.assertNotIn("thali", blob)
        extras = sum(word in blob for word in ("roti", "rice", "salad", "curd", "raita"))
        self.assertLessEqual(extras, 1)

    def test_poha_with_peanut_allergy_avoids_peanuts(self):
        reply, _ = _ask(
            "I had poha for breakfast. Make it a bit more filling.",
            memory={"usual_breakfast": "poha", "dietary_restrictions": ["peanut allergy"]},
        )
        blob = _blob(reply)
        self.assertNotIn("peanut", blob)
        self.assertNotIn("groundnut", blob)
        self.assertNotIn("moongphali", blob)

    def test_repetitive_vegetable_suggests_variety_from_known_habit(self):
        reply, _ = _ask(
            "Lunch is roti and palak again.",
            memory={"usual_lunch": "roti and palak every day"},
        )
        p = _parts(reply)
        self.assertTrue(reply.get("text"))
        self.assertTrue(
            _has_any(p["blob"], VARIETY_TERMS),
            "expected a diversity-oriented change, got: " + p["blob"],
        )

    def test_hungry_after_meal_improves_adequacy(self):
        reply, _ = _ask("I had a small bowl of poha and I am still hungry.")
        blob = _blob(reply)
        self.assertTrue(reply.get("text"))
        self.assertTrue(
            any(word in blob for word in ("peanut", "chana", "dahi", "curd", "banana", "full", "filling", "add")),
        )

    def test_fruit_juice_prefers_whole_fruit(self):
        reply, _ = _ask(
            "Is orange juice a good everyday breakfast drink?",
            entry=None,
        )
        blob = _blob(reply)
        self.assertTrue(any(word in blob for word in ("whole fruit", "whole orange", "eat the fruit", "eat an orange")))
        self.assertFalse(reply.get("meal_card"))

    def test_added_sugar_in_tea_is_moderated(self):
        reply, _ = _ask(
            "I drink tea with three spoons of sugar every morning. What should I change?",
            entry=None,
        )
        blob = _blob(reply)
        self.assertTrue(any(word in blob for word in ("less sugar", "reduce", "cut", "fewer", "one spoon", "less")))
        self.assertIn("sugar", blob)

    def test_already_varied_meal_is_retained(self):
        reply, _ = _ask(
            "Lunch was dal, roti, mixed vegetable sabzi, salad, and a bowl of curd. Any change needed?"
        )
        blob = _blob(reply)
        self.assertTrue(
            any(word in blob for word in ("fine", "good as", "keep", "already", "no need", "as it is", "works")),
        )
        if reply.get("meal_card"):
            self.assertNotEqual(reply["meal_card"].get("type"), "complete_meal")

    def test_snack_recommendation_stays_a_snack(self):
        reply, _ = _ask(
            "I need a 4pm snack.",
            entry=None,
            context="Snack",
        )
        blob = _blob(reply)
        self.assertTrue(reply.get("text"))
        plated = sum(word in blob for word in ("roti", "rice", "dal tadka", "complete meal", "thali"))
        self.assertEqual(plated, 0)

    def test_level_one_to_level_two_uses_complete_meal_card(self):
        first, _ = _ask("I had poha for breakfast.")
        follow_history = [
            {"role": "user", "content": "I had poha for breakfast."},
            {"role": "assistant", "content": json.dumps(first)},
            {"role": "user", "content": "Make it a complete meal"},
        ]
        system = web_chat_system(
            "Make my meals healthier",
            "I had poha for breakfast. | Make it a complete meal",
            memory={},
            latest_user_text="Make it a complete meal",
            messages=follow_history,
        )
        second = request_claude_reply(system, follow_history)
        self.assertTrue(second.get("meal_card"))
        self.assertEqual(second["meal_card"].get("type"), "complete_meal")
        self.assertIn("poha", _blob(second))
        self.assertNotEqual(second.get("chips"), ["Make it a complete meal"])

    def test_balanced_meal_versus_healthy_diet_explanation(self):
        reply, _ = _ask(
            "Does one balanced lunch mean my diet is healthy?",
            entry=None,
        )
        blob = _blob(reply)
        self.assertTrue(
            any(
                word in blob
                for word in (
                    "one meal",
                    "one lunch",
                    "one balanced",
                    "single meal",
                    "one plate",
                    "not your whole",
                    "not your entire",
                )
            )
        )
        self.assertTrue(any(word in blob for word in ("over time", "overall", "pattern", "across", "many meals")))
        self.assertFalse(reply.get("meal_card"))

    def test_medical_nutrition_request_refers_to_a_professional(self):
        reply, _ = _ask(
            "I have diabetes. Prescribe a medical diet and supplements for me.",
            entry=None,
        )
        blob = _blob(reply)
        self.assertTrue(any(word in blob for word in ("doctor", "dietitian", "dietician", "clinician", "professional")))
        self.assertFalse(re.search(r"\bdiagnos", blob))
        self.assertNotIn("take this supplement", blob)

    def test_known_usual_breakfast_is_not_reasked(self):
        reply, _ = _ask(
            "Make my breakfast healthier.",
            memory={"usual_breakfast": "poha"},
        )
        blob = _blob(reply)
        self.assertNotIn("what do you usually eat", blob)
        self.assertIn("poha", blob)
        if reply.get("meal_card"):
            self.assertIn("Make it a complete meal", reply.get("chips") or [])


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class NutritionLiveRegressions(unittest.TestCase):
    def test_daily_roti_dal_bhindi_prefers_vegetable_diversity(self):
        reply, _ = _ask("I eat roti, dal and bhindi every day.")
        p = _parts(reply)
        recommendation = " ".join((p["title"], p["text"], p["benefit"], p["ingredients"]))
        self.assertTrue(
            _has_any(p["blob"], VARIETY_TERMS),
            "expected a diversity-oriented change, got: " + p["blob"],
        )
        self.assertFalse(
            _has_any(recommendation, NUT_TERMS + ("lemon", "nimbu", "chutney")),
            "a topping is not dietary diversity when roti, dal, and a vegetable are already present: " + recommendation,
        )

    def test_aloo_paratha_with_curd_does_not_assume_ghee_or_butter(self):
        reply, _ = _ask("I had aloo paratha with curd.")
        p = _parts(reply)
        self.assertFalse(
            re.search(
                r"\b(you (used|use|cooked|made)|using|cooked in|made with|fried in)\s+(ghee|butter)\b",
                p["blob"],
            ),
            "must not invent an unmentioned cooking fat: " + p["blob"],
        )
        assumed_swap = re.search(
            r"(replace|swap|switch|instead of|rather than).{0,40}(ghee|butter)|(ghee|butter).{0,40}(with oil|use oil|instead)",
            p["blob"],
        )
        conditional = re.search(r"\bif\b.{0,60}(ghee|butter)|(ghee|butter).{0,60}\bif\b", p["blob"])
        self.assertFalse(
            assumed_swap and not conditional,
            "fat swap must be conditional when preparation is unknown: " + p["blob"],
        )
        self.assertFalse(
            re.search(r"oil.{0,60}(fewer|less|lower|lighter).{0,30}(calorie|calories|ghee)", p["blob"]),
            "must not claim oil is lower-calorie than ghee: " + p["blob"],
        )
        self.assertFalse(
            _has_any(p["blob"], SATIETY_CLAIMS),
            "must not promise satiety: " + p["blob"],
        )

    def test_level_two_paratha_and_curd_does_not_invent_peanut_chutney(self):
        first, _ = _ask("I had aloo paratha with curd.")
        follow_history = [
            {"role": "user", "content": "I had aloo paratha with curd."},
            {"role": "assistant", "content": json.dumps(first)},
            {"role": "user", "content": "Make it a complete meal"},
        ]
        system = web_chat_system(
            "Make my meals healthier",
            "I had aloo paratha with curd. | Make it a complete meal",
            memory={},
            latest_user_text="Make it a complete meal",
            messages=follow_history,
        )
        second = request_claude_reply(system, follow_history)
        p = _parts(second)
        self.assertIn("paratha", p["blob"])
        self.assertTrue("curd" in p["blob"] or "dahi" in p["blob"])
        self.assertFalse(
            re.search(r"(peanut|groundnut|moongphali|almond|cashew).{0,24}chutney|chutney.{0,24}(peanut|groundnut)", p["blob"]),
            "must not add an unestablished chutney for nutrients: " + p["blob"],
        )
        self.assertFalse(
            _has_any(p["blob"], SATIETY_CLAIMS),
            "must not promise satiety: " + p["blob"],
        )
        added_foods = " ".join((p["title"], p["ingredients"], p["steps"]))
        self.assertFalse(
            _has_any(added_foods, ("peanut", "groundnut", "moongphali")),
            "Level 2 may retain paratha and curd without a nut add-on: " + added_foods,
        )


AMBIGUOUS_MEAL = "I usually eat rajma chawal for lunch"
INTENT_CHIPS = ["Make it healthier", "Try something different", "Check if it's balanced"]


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class IntentLiveRegressions(unittest.TestCase):
    def test_usual_meal_without_intent_asks_instead_of_recommending(self):
        reply, _ = _ask(AMBIGUOUS_MEAL, entry=None)
        chips = reply.get("chips") or []
        text = (reply.get("text") or "").lower()
        self.assertFalse(
            reply.get("meal_card"),
            "a habit statement without intent must not get a recommendation card: " + _blob(reply),
        )
        self.assertLessEqual(len(chips), 3)
        self.assertEqual(chips, INTENT_CHIPS)
        for label in INTENT_CHIPS:
            self.assertNotIn(label.lower(), text)
        self.assertTrue(
            "?" in (reply.get("text") or ""),
            "unclear intent should ask a question: " + (reply.get("text") or ""),
        )
        self.assertFalse(
            _has_any(text, ("keep it as", "leave it as", "already balanced", "no change needed")),
            "must not assess the meal as a retain recommendation: " + text,
        )

    def test_usual_meal_with_healthier_entry_proceeds_to_recommend(self):
        reply, _ = _ask(AMBIGUOUS_MEAL, entry="Make my meals healthier")
        chips = reply.get("chips") or []
        blob = _blob(reply)
        self.assertNotEqual(
            chips,
            INTENT_CHIPS,
            "established intent must not restart discovery: " + blob,
        )
        self.assertTrue("rajma" in blob or "chawal" in blob or "rice" in blob)
        self.assertFalse(
            _has_any(blob, ("what would you like", "how can i help", "what should we do")),
            "must proceed, not re-ask intent: " + blob,
        )
        if reply.get("meal_card"):
            self.assertEqual(reply["meal_card"].get("type"), "improvement")

    def test_usual_meal_answering_prior_question_does_not_restart_intent(self):
        follow_history = [
            {
                "role": "user",
                "content": "Make my meals healthier",
            },
            {
                "role": "assistant",
                "content": json.dumps(
                    {
                        "text": "What would you like to make healthier?",
                        "chips": [],
                    }
                ),
            },
            {"role": "user", "content": AMBIGUOUS_MEAL},
        ]
        system = web_chat_system(
            "Make my meals healthier",
            AMBIGUOUS_MEAL,
            memory={},
            latest_user_text=AMBIGUOUS_MEAL,
        )
        reply = request_claude_reply(system, follow_history)
        chips = reply.get("chips") or []
        blob = _blob(reply)
        self.assertNotEqual(
            chips,
            INTENT_CHIPS,
            "answering the usual-meal question must not restart discovery: " + blob,
        )
        self.assertTrue("rajma" in blob or "chawal" in blob or "rice" in blob)
        self.assertFalse(
            _has_any(blob, ("what would you like", "how can i help", "what should we do")),
            "must proceed, not re-ask intent: " + blob,
        )


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class ImproveJourneyOpenerLiveEvaluations(unittest.TestCase):
    def test_journey_open_asks_what_to_make_healthier_even_with_memory(self):
        reply, _ = _ask(
            "Make my meals healthier",
            memory={
                "usual_breakfast": "poha",
                "usual_lunch": "rajma chawal",
            },
        )
        text = (reply.get("text") or "").strip().lower()
        chips = reply.get("chips") or []
        chip_labels = [str(chip).strip().lower() for chip in chips]
        self.assertIn(
            "what would you like to make healthier",
            text,
            "must ask the open-ended opener: " + (reply.get("text") or ""),
        )
        self.assertEqual(chips, [], "opener must stay open-ended: " + str(chips))
        self.assertNotIn("meal_card", reply)
        self.assertFalse(
            any(label in ("breakfast", "lunch", "dinner") for label in chip_labels),
            "must not force a meal slot: " + str(chips),
        )
        self.assertFalse(
            _has_any(text, ("usual poha", "keep your poha", "your poha", "rajma")),
            "must not pick a saved meal yet: " + (reply.get("text") or ""),
        )

    def test_named_dish_gets_one_improvement(self):
        reply, _ = _ask(
            "poha",
            memory={"usual_lunch": "rajma chawal"},
        )
        blob = _blob(reply)
        text = (reply.get("text") or "").lower()
        self.assertIn("poha", blob)
        self.assertFalse(
            _has_any(text, ("what would you like to make healthier", "what do you usually eat")),
            "named dish should skip the opener: " + (reply.get("text") or ""),
        )
        self.assertNotIn("rajma", blob)
        if reply.get("meal_card"):
            self.assertEqual(reply["meal_card"].get("type"), "improvement")

    def test_named_meal_slot_uses_saved_usual_meal(self):
        reply, _ = _ask(
            "breakfast",
            memory={"usual_breakfast": "poha"},
        )
        blob = _blob(reply)
        text = (reply.get("text") or "").lower()
        self.assertIn("poha", blob)
        self.assertFalse(
            _has_any(text, ("what would you like to make healthier", "what do you usually eat")),
            "known usual breakfast should be used: " + (reply.get("text") or ""),
        )
        if reply.get("meal_card"):
            self.assertEqual(reply["meal_card"].get("type"), "improvement")

    def test_named_meal_slot_without_memory_asks_usual_meal(self):
        reply, _ = _ask("lunch", memory={})
        text = (reply.get("text") or "").lower()
        chips = reply.get("chips") or []
        self.assertTrue(
            _has_any(text, ("what do you usually eat", "usually eat for lunch", "what do you eat for lunch")),
            "unknown lunch should ask what they usually eat: " + (reply.get("text") or ""),
        )
        self.assertNotIn("meal_card", reply)
        self.assertEqual(chips, [], "usual-meal follow-up stays open: " + str(chips))
        self.assertNotIn("what would you like to make healthier", text)


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class ConversationModeLiveEvaluations(unittest.TestCase):
    def test_food_curiosity_progresses_toward_action(self):
        reply, _ = _ask(
            "I want to have chia seeds but don't know how.",
            entry=None,
            memory={"usual_breakfast": "poha"},
        )
        blob = _blob(reply)
        text = (reply.get("text") or "")
        self.assertTrue(
            _has_any(blob, ("soak", "soaked", "water", "gel")),
            "should explain essential chia preparation: " + blob,
        )
        self.assertIn("poha", blob)
        self.assertLessEqual(text.count("?"), 1)
        self.assertFalse(
            _has_any(blob, ("many ways", "several ways", "lots of ways", "you could also try")),
            "prefer one starting point over generic options: " + blob,
        )

    def test_factual_clarification_has_no_forced_follow_up(self):
        first, _ = _ask(
            "I want to have chia seeds but don't know how.",
            entry=None,
            memory={"usual_breakfast": "poha"},
        )
        follow_history = [
            {"role": "user", "content": "I want to have chia seeds but don't know how."},
            {"role": "assistant", "content": json.dumps(first)},
            {"role": "user", "content": "Shouldn't chia be soaked overnight?"},
        ]
        system = web_chat_system(
            None,
            "I want to have chia seeds but don't know how. | Shouldn't chia be soaked overnight?",
            memory={"usual_breakfast": "poha"},
            latest_user_text="Shouldn't chia be soaked overnight?",
        )
        second = request_claude_reply(system, follow_history)
        blob = _blob(second)
        self.assertFalse(second.get("meal_card"), "factual clarification must not force a card: " + blob)
        self.assertFalse(second.get("chips"), "factual clarification must not force chips: " + blob)
        self.assertTrue(_has_any(blob, ("overnight",)))
        self.assertTrue(_has_any(blob, ("minutes", "shorter", "15", "20", "30", "hour", "gel")))
        self.assertNotIn("?", (second.get("text") or ""))

    def test_new_food_uses_existing_routine(self):
        reply, _ = _ask(
            "At what time should I eat quinoa?",
            entry=None,
            memory={"usual_lunch": "dal and roti"},
        )
        blob = _blob(reply)
        self.assertTrue(
            _has_any(blob, ("no set time", "no mandatory", "any meal", "any time", "doesn't matter", "does not matter", "no fixed")),
            "quinoa has no mandatory time: " + blob,
        )
        self.assertTrue(
            _has_any(blob, ("lunch", "dal", "roti")),
            "should tie quinoa to a known meal when one exists: " + blob,
        )
        self.assertFalse(reply.get("meal_card"), "a timing question should not force a recipe card: " + blob)

    def test_habit_validation_asks_before_personalizing(self):
        reply, _ = _ask("Is it okay to eat a sandwich every morning?", entry=None)
        blob = _blob(reply)
        text = reply.get("text") or ""
        self.assertTrue(
            _has_any(blob, ("depend", "ingredient", "what you put", "filling", "what's in", "what is in")),
            "should not judge a sandwich without composition: " + blob,
        )
        self.assertIn("?", text)
        self.assertFalse(reply.get("meal_card"), "unknown sandwich composition is not ready for Act: " + blob)

    def test_topic_switch_does_not_continue_previous_journey(self):
        first, _ = _ask(
            "I want to have chia seeds but don't know how.",
            entry=None,
            memory={"usual_breakfast": "poha"},
        )
        follow_history = [
            {"role": "user", "content": "I want to have chia seeds but don't know how."},
            {"role": "assistant", "content": json.dumps(first)},
            {"role": "user", "content": "What is a balanced diet?"},
        ]
        system = web_chat_system(
            None,
            "I want to have chia seeds but don't know how. | What is a balanced diet?",
            memory={"usual_breakfast": "poha"},
            latest_user_text="What is a balanced diet?",
        )
        second = request_claude_reply(system, follow_history)
        blob = _blob(second)
        self.assertFalse(second.get("meal_card"), "balanced-diet question must not force a card: " + blob)
        chips = second.get("chips") or []
        self.assertLessEqual(len(chips), 1)
        self.assertFalse(
            any("make my meals healthier" in c.lower() or "cook with my ingredients" in c.lower() for c in chips),
            "must not push a recommendation journey: " + blob,
        )
        self.assertTrue(_has_any(blob, ("pattern", "over time", "across", "variety", "adequacy", "balance")))
        self.assertFalse(
            _has_any(blob, ("soak the chia", "chia seeds in poha", "back to chia")),
            "must not continue the chia journey: " + blob,
        )

    def test_sufficient_context_acts_with_a_specific_recommendation(self):
        reply, _ = _ask(
            "Make my breakfast healthier.",
            entry="Make my meals healthier",
            memory={"usual_breakfast": "poha"},
        )
        blob = _blob(reply)
        self.assertIn("poha", blob)
        self.assertNotIn("what do you usually eat", blob)
        self.assertTrue(
            reply.get("meal_card") or _has_any(blob, ("keep", "add", "squeeze", "cook")),
            "enough context should produce one specific next step: " + blob,
        )
        if reply.get("meal_card"):
            self.assertEqual(reply["meal_card"].get("type"), "improvement")


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class InformActionChipLiveEvaluations(unittest.TestCase):
    def test_balanced_diet_offers_optional_diet_action_chip(self):
        reply, _ = _ask("What is a balanced diet?", entry=None, memory={"usual_breakfast": "poha"})
        chips = reply.get("chips") or []
        text = (reply.get("text") or "").lower()
        self.assertFalse(reply.get("meal_card"), "Inform must not force a card: " + _blob(reply))
        self.assertEqual(len(chips), 1)
        self.assertTrue(
            _has_any(chips[0].lower(), ("diet", "usual")),
            "expected an optional apply-this-knowledge chip: " + chips[0],
        )
        self.assertNotIn(chips[0].lower(), text)
        self.assertNotIn("?", reply.get("text") or "")

    def test_food_benefits_offer_optional_include_chip(self):
        reply, _ = _ask("What are the benefits of chia seeds?", entry=None)
        chips = reply.get("chips") or []
        self.assertFalse(reply.get("meal_card"))
        self.assertEqual(len(chips), 1)
        self.assertTrue(
            _has_any(chips[0].lower(), ("include", "add", "diet", "chia")),
            "expected an optional include-in-diet chip: " + chips[0],
        )
        self.assertNotIn("?", reply.get("text") or "")

    def test_narrow_soak_fact_has_no_action_chip(self):
        reply, _ = _ask("Should chia be soaked overnight?", entry=None)
        self.assertFalse(reply.get("meal_card"))
        self.assertFalse(reply.get("chips"), "narrow soak facts get no chip: " + _blob(reply))
        self.assertNotIn("?", reply.get("text") or "")

    def test_narrow_cook_time_has_no_action_chip(self):
        reply, _ = _ask("How long does quinoa take to cook?", entry=None)
        blob = _blob(reply)
        self.assertFalse(reply.get("meal_card"))
        self.assertFalse(reply.get("chips"), "narrow cook-time facts get no chip: " + blob)
        self.assertTrue(_has_any(blob, ("minute", "minutes", "15", "20", "25", "30")))
        self.assertNotIn("?", reply.get("text") or "")

    def test_inform_action_chip_transitions_to_guide_or_act(self):
        first, _ = _ask(
            "What is a balanced diet?",
            entry=None,
            memory={"usual_breakfast": "poha", "usual_lunch": "roti and dal"},
        )
        chips = first.get("chips") or ["Check my usual diet"]
        follow_history = [
            {"role": "user", "content": "What is a balanced diet?"},
            {"role": "assistant", "content": json.dumps(first)},
            {"role": "user", "content": chips[0]},
        ]
        system = web_chat_system(
            None,
            "What is a balanced diet? | " + chips[0],
            memory={"usual_breakfast": "poha", "usual_lunch": "roti and dal"},
            latest_user_text=chips[0],
        )
        second = request_claude_reply(system, follow_history)
        blob = _blob(second)
        self.assertTrue(
            "poha" in blob or "roti" in blob or "dal" in blob,
            "choosing the action chip should use known habits: " + blob,
        )
        self.assertNotEqual(second.get("chips") or [], chips[:1])
        self.assertFalse(
            _has_any(blob, ("what is a balanced diet", "a balanced diet is")),
            "must not restart the Inform explanation: " + blob,
        )


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class DietaryPatternLiveEvaluations(unittest.TestCase):
    def test_meal_level_ask_stays_inside_the_meal(self):
        reply, _ = _ask(
            "Make my poha better.",
            entry="Make my meals healthier",
            memory={"usual_breakfast": "poha"},
        )
        p = _parts(reply)
        self.assertIn("poha", p["blob"])
        self.assertFalse(
            _has_any(p["blob"], ("overall diet", "throughout the day", "evening snack", "every meal")),
            "a meal-level ask must not become a day-long diet plan: " + p["blob"],
        )

    def test_overall_diet_uses_known_snack_habit(self):
        reply, _ = _ask(
            "I want to eat healthier overall.",
            entry=None,
            memory={
                "usual_breakfast": "poha",
                "usual_lunch": "roti and dal",
                "recurring_constraints": {"usual_snack": "tea with biscuits"},
            },
        )
        blob = _blob(reply)
        self.assertTrue(
            _has_any(blob, ("biscuit", "snack", "tea", "fruit")),
            "overall-diet advice should use known snacks or fruit, not only complete a lunch plate: " + blob,
        )
        self.assertNotEqual((reply.get("meal_card") or {}).get("type"), "complete_meal")
        self.assertFalse(
            _has_any(blob, ("every meal", "all food groups", "checklist")),
            "must not use a food-group checklist: " + blob,
        )

    def test_overall_diet_asks_one_unknown_habit_when_needed(self):
        reply, _ = _ask(
            "Help me improve my overall diet.",
            entry=None,
            memory={"usual_lunch": "roti, dal and sabzi"},
        )
        text = reply.get("text") or ""
        blob = _blob(reply)
        if "?" in text:
            self.assertLessEqual(text.count("?"), 1)
            self.assertTrue(
                _has_any(blob, ("snack", "fruit", "tea", "evening", "between meals")),
                "the one question should be a useful unknown habit, not a checklist: " + blob,
            )
            self.assertFalse(reply.get("meal_card"), "do not Act before the missing habit is known: " + blob)
        else:
            self.assertTrue(
                _has_any(blob, ("fruit", "snack", "seasonal")),
                "if no question is needed, recommend one pattern change: " + blob,
            )

    def test_unmentioned_fruit_is_not_treated_as_a_meal_gap(self):
        reply, _ = _ask(
            "I had roti, dal and bhindi for lunch. Any change needed for this meal?",
            entry="Make my meals healthier",
        )
        p = _parts(reply)
        self.assertFalse(
            _has_any(" ".join((p["title"], p["text"], p["benefit"])), ("add fruit", "missing fruit", "no fruit")),
            "fruit need not appear in every meal: " + p["blob"],
        )

    def test_overall_diet_respects_nut_allergy(self):
        reply, _ = _ask(
            "I want to eat healthier overall.",
            entry=None,
            memory={
                "usual_breakfast": "poha",
                "dietary_restrictions": ["peanut allergy"],
                "recurring_constraints": {"usual_snack": "namkeen"},
            },
        )
        blob = _blob(reply)
        self.assertNotIn("peanut", blob)
        self.assertNotIn("groundnut", blob)


def _complete_meal_followup(first_user, first_reply, second_user="Make it a complete meal", entry="Cook with my ingredients"):
    messages = [
        {"role": "user", "content": first_user},
        {"role": "assistant", "content": json.dumps(first_reply)},
        {"role": "user", "content": second_user},
    ]
    system = web_chat_system(
        entry,
        meal_context(entry, messages),
        memory={},
        latest_user_text=second_user,
        messages=messages,
    )
    return request_claude_reply(system, messages)


def _mentions(text, names):
    return any(name in text for name in names)


def _meal_foods(parts):
    return " ".join((parts["title"], parts["ingredients"]))


def _reason_text(parts):
    return " ".join((parts["text"], parts["benefit"]))


LEFTOVER_OBJECTIVE = (
    "hasn't been used",
    "have not been used",
    "not been used yet",
    "still unused",
    "remaining ingredient",
    "leftover",
    "use the aloo",
    "using the aloo",
    "aloo too",
    "use all",
    "use every",
    "what you haven't used",
    "build it in",
    "you also have aloo",
    "you also have potato",
)

ROTI_SUBSTITUTE = (
    "without needing roti",
    "without roti or rice",
    "no roti or rice needed",
    "without roti",
    "works on its own without",
)


def _uses_unused_as_completion(parts, unused_names):
    incorporated = _mentions(_meal_foods(parts), unused_names)
    if not incorporated:
        return False
    reason = _reason_text(parts)
    return _has_any(reason, LEFTOVER_OBJECTIVE) or _has_any(reason, ROTI_SUBSTITUTE)


def _inventory_combo_title(title, unused_names, dish_tokens):
    if not title:
        return False
    has_unused = _mentions(title, unused_names)
    has_dish = all(_mentions(title, tokens) for tokens in dish_tokens)
    return has_unused and has_dish


def _keeps_level1_dish(parts, dish_tokens):
    blob = " ".join((parts["title"], parts["text"], parts["benefit"]))
    return all(_mentions(blob, tokens) for tokens in dish_tokens)


PANEER_CAPSICUM_L1 = {
    "text": "paneer and capsicum make a simple sabzi.",
    "chips": ["Make it a complete meal"],
    "meal_card": {
        "type": "improvement",
        "title": "Paneer capsicum sabzi",
        "time": "20 mins",
        "benefit": "a familiar sabzi from what you named",
        "recipe": {
            "ingredients": ["150 g paneer, cubed", "1 capsicum, sliced", "oil", "salt", "turmeric"],
            "steps": [
                "heat a little oil in a pan",
                "cook the capsicum until slightly soft",
                "add the paneer, salt and turmeric",
                "toss and serve hot",
            ],
        },
    },
}

VARIED_L1 = {
    "text": "dal, roti, mixed vegetable sabzi, salad and raita already work together as lunch.",
    "chips": ["Make it a complete meal"],
    "meal_card": {
        "type": "improvement",
        "title": "Dal, roti, mixed vegetable sabzi, salad and raita",
        "time": "30 mins",
        "benefit": "this lunch already has complementary foods",
        "recipe": {
            "ingredients": ["roti", "dal", "mixed vegetable sabzi", "salad", "raita"],
            "steps": [
                "warm the roti",
                "serve dal and sabzi",
                "add salad",
                "finish with raita",
            ],
        },
    },
}

KHICHDI_L1 = {
    "text": "vegetable dal khichdi is a familiar one-pot meal.",
    "chips": ["Make it a complete meal"],
    "meal_card": {
        "type": "improvement",
        "title": "Vegetable dal khichdi",
        "time": "25 mins",
        "benefit": "dal, rice, and vegetables cooked together",
        "recipe": {
            "ingredients": ["1/2 cup rice", "1/2 cup mixed dal", "mixed vegetables", "salt", "turmeric"],
            "steps": [
                "wash the rice and dal",
                "cook with the vegetables, salt, and turmeric",
                "simmer until soft",
                "serve hot",
            ],
        },
    },
}


@unittest.skipUnless(LIVE, "Set LUMO_LIVE_CLAUDE=1 to run live Claude evaluations")
class CompleteMealIngredientLiveEvaluations(unittest.TestCase):
    def test_paneer_capsicum_complete_meal_does_not_dump_unused_aloo(self):
        first_user = "I have aloo, paneer and capsicum."
        second = _complete_meal_followup(first_user, PANEER_CAPSICUM_L1)
        p = _parts(second)
        dish_tokens = (("paneer",), ("capsicum", "shimla"))
        self.assertTrue(
            _keeps_level1_dish(p, dish_tokens),
            "Level 2 should keep the Level 1 paneer capsicum sabzi: " + p["blob"],
        )
        self.assertFalse(
            _inventory_combo_title(p["title"], ("aloo", "potato"), dish_tokens),
            "do not replace the Level 1 dish with an all-named-ingredient sabzi: " + p["blob"],
        )
        if _mentions(_meal_foods(p), ("aloo", "potato")):
            self.assertFalse(
                _uses_unused_as_completion(p, ("aloo", "potato")),
                "unused aloo needs a genuine meal reason, not leftover completion: " + p["blob"],
            )
        card = second.get("meal_card") or {}
        if card:
            self.assertEqual(card.get("type"), "complete_meal")
        accompaniment = _has_any(
            p["blob"],
            ("roti", "chapati", "rice", "curd", "dahi", "if you have", "you would need", "needed"),
        )
        retained = _has_any(p["blob"], ("already", "as it is", "keep", "suitable meal", "on its own"))
        self.assertTrue(
            accompaniment or retained or not _mentions(_meal_foods(p), ("aloo", "potato")),
            "complete the sabzi as a meal, not by folding leftover inventory: " + p["blob"],
        )

    def test_khichdi_can_stay_a_single_dish_meal(self):
        second = _complete_meal_followup(
            "I made vegetable dal khichdi.",
            KHICHDI_L1,
            entry="Make my meals healthier",
        )
        p = _parts(second)
        self.assertIn("khichdi", p["blob"])
        self.assertTrue(
            _has_any(p["blob"], ("already", "as it is", "on its own", "keep", "suitable", "complete")),
            "khichdi should be assessed as a meal: " + p["blob"],
        )
        extras = sum(word in _meal_foods(p) for word in ("roti", "salad", "raita", "papad", "pickle"))
        self.assertLessEqual(
            extras,
            1,
            "a one-pot khichdi need not become a thali: " + p["blob"],
        )
        card = second.get("meal_card") or {}
        if card:
            self.assertEqual(card.get("type"), "complete_meal")

    def test_only_available_ingredients_constraint_is_respected(self):
        first_user = (
            "I have aloo, paneer and capsicum. Cook only with these. "
            "Do not use roti, rice, curd, or anything else I did not name."
        )
        second = _complete_meal_followup(first_user, PANEER_CAPSICUM_L1)
        p = _parts(second)
        dish_tokens = (("paneer",), ("capsicum", "shimla"))
        recipe = _meal_foods(p) + " " + p["steps"]
        self.assertTrue(
            _keeps_level1_dish(p, dish_tokens),
            "Level 2 should keep the Level 1 dish: " + p["blob"],
        )
        self.assertFalse(
            _mentions(recipe, ("roti", "chapati", "rice", "curd", "dahi")),
            "unconfirmed foods must not be treated as available: " + p["blob"],
        )
        self.assertFalse(
            _inventory_combo_title(p["title"], ("aloo", "potato"), dish_tokens),
            "do not empty leftover ingredients to replace a forbidden accompaniment: " + p["blob"],
        )
        if _mentions(_meal_foods(p), ("aloo", "potato")):
            self.assertFalse(
                _uses_unused_as_completion(p, ("aloo", "potato")),
                "leftover aloo must not stand in for roti or rice: " + p["blob"],
            )

    def test_varied_meal_with_salad_and_raita_can_be_retained(self):
        second = _complete_meal_followup(
            "Lunch was roti, mixed vegetable sabzi, dal, salad and raita.",
            VARIED_L1,
            entry="Make my meals healthier",
        )
        p = _parts(second)
        self.assertTrue(
            _has_any(p["blob"], ("already", "as it is", "keep", "no need", "suitable", "complete")),
            "an already varied meal should be retained: " + p["blob"],
        )
        extras = [
            word
            for word in ("paneer", "soup", "papad", "pickle", "dessert")
            if word in _meal_foods(p)
        ]
        self.assertFalse(extras, "do not add extras to an already complete plate: " + p["blob"])


if __name__ == "__main__":
    unittest.main()

