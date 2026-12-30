import unittest
from app.classifier.activity_evidence import activity_evidence, guarded_prediction


class FoodWasteEvidenceTests(unittest.TestCase):
    def test_single_explicit_food_waste_disposal(self):
        seen = []
        def predictor(text):
            seen.append(text)
            return {"category": "waste", "suggested_category": "waste", "confidence": .99}
        result = guarded_prediction("Food waste sent to landfill", predictor)
        self.assertEqual(seen, ["waste sent to landfill"])
        self.assertEqual(result["category"], "waste")
        self.assertEqual(activity_evidence("Kitchen food waste to landfill")[0], {"waste"})

    def test_mixed_and_unknown_still_abstain(self):
        for description in ("food waste sent to landfill and electricity bill",
                            "rice and diesel", "Japan", "Example Person"):
            with self.subTest(description=description):
                result = guarded_prediction(description, lambda text: self.fail("must not score"))
                self.assertIsNone(result["category"])

    def test_conflicting_model_result_still_abstains(self):
        result = guarded_prediction("Food waste sent to landfill",
                                    lambda _: {"category": "food"})
        self.assertIsNone(result["category"])

    def test_meal_purchases_unchanged(self):
        self.assertEqual(activity_evidence("Kottu roti")[0], {"food"})
        self.assertEqual(activity_evidence("Fresh apple")[0], {"food"})


if __name__ == "__main__":
    unittest.main()
