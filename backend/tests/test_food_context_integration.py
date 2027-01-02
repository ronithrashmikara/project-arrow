import unittest

from app.classifier.food_context_service import (
    classify_reviewed_food_item,
)

class FoodContextIntegrationTests(unittest.TestCase):

    def test_verified_food(self):
        result = classify_reviewed_food_item(
            "Pineapple",
            "food_purchase",
            verified_by_server=True,
        )
        self.assertEqual(result["category"], "food")
        self.assertTrue(result["food_context_applied"])
        self.assertTrue(result["review_required"])

    def test_unverified_food(self):
        result = classify_reviewed_food_item(
            "Pineapple",
            "food_purchase",
            verified_by_server=False,
        )
        self.assertFalse(result["food_context_applied"])

    def test_non_food(self):
        result = classify_reviewed_food_item(
            "Diesel generator",
            "food_purchase",
            verified_by_server=True,
        )
        self.assertFalse(result["food_context_applied"])
        self.assertEqual(result["category"], "diesel")

    def test_no_auto_approval(self):
        result = classify_reviewed_food_item(
            "Carrot",
            "food_purchase",
            verified_by_server=True,
        )
        self.assertTrue(result["review_required"])
        self.assertFalse(result["approved"])

if __name__ == "__main__":
    unittest.main(verbosity=2)
