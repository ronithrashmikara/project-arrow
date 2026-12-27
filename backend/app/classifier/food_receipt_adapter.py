"""Opt-in context adapter for manually verified FOOD-PURCHASE receipt lines.

This does not OCR, train the model, guess the item or make a GHG calculation.
Only invoke if receipt type is independently verified as food_purchase.
"""
import re

# General-purpose, explicitly reviewed ingredient vocabulary. Extend only after
# separate manual review. Unknown descriptions are NEVER inferred as food.
FOOD_TERMS = {
    "pineapple", "mango", "banana", "orange", "lime", "melon", "watermelon",
    "carrot", "carrots", "beans", "cabbage", "chilli", "chili", "tomato",
    "tomatoes", "potato", "potatoes", "sweet potato", "onion", "coconut",
    "garlic", "ginger", "mushroom", "cucumber", "lettuce", "pumpkin",
    "cashew nuts", "peanut", "white rice", "rice", "sugar", "baking powder",
    "cinnamon", "tomato sauce", "vanilla flavour", "vanilla flavor", "kithul treacle",
    "polos", "polos (young jackfruit)", "kohila", "chicken", "fish",
    "beef", "eggs", "milk", "yogurt", "yoghurt", "bread", "olive oil",
}
# This list is intentionally stricter than the ML model's training set.
BLOCK_TERMS = re.compile(r"\b(waste|disposal|garbage|landfill|repair|maintenance|\n    laundry|invoice value|bank|payment|electricity|kwh|meter|water bill|\n    diesel|petrol|kerosene|lpg|fuel|service charge|labour)\b".replace('\n    ',''), re.I)


def adapt_food_receipt_description(description, receipt_type, manually_verified=False):
    """Return (model_input, adapted, reason). Never infer receipt type from text.

    An explicit human-verified food_purchase context is essential. Original
    description stays available to audit/report. Category remains advisory.
    """
    raw = str(description or '').strip()
    normalized = re.sub(r'\s+', ' ', raw.casefold()).strip(' .,-')
    normalized = {'water melon': 'watermelon'}.get(normalized, normalized)
    if receipt_type != 'food_purchase' or not manually_verified:
        return raw, False, 'Receipt type is not independently verified as food purchase'
    if BLOCK_TERMS.search(normalized):
        return raw, False, 'Description contains an unrelated or ambiguous activity'
    if normalized not in FOOD_TERMS:
        return raw, False, 'Item not in reviewed food vocabulary; human review required'
    return f'fresh food ingredients purchase: {normalized}', True, 'Verified food-purchase context added; category still requires human confirmation'
