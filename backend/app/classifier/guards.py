"""Conservative review rules, independent of statistical model confidence."""
import re

# Only strong category evidence participates; e.g. food waste is not food purchases.
ANCHORS = {
    "electricity": r"\b(electricity|electrical energy|grid power|kwh|ceb|leco)\b",
    "diesel": r"\b(diesel|gas oil)\b",
    "petrol": r"\b(petrol|gasoline|motor spirit)\b",
    "lpg": r"\b(lpg|propane|butane|cooking gas|liquefied petroleum gas)\b",
    "kerosene": r"\b(kerosene|paraffin)\b",
    "fuel": r"\b(charcoal|coal|firewood|fuelwood|wood pellets?|wood briquettes?|biomass fuel|rice husk fuel|paddy husk fuel|bagasse fuel|coconut husk fuel|coconut shell fuel|solid fuel|anguru|dara)\b",
    "food": r"\b(beef|chicken|vegetables?|fruit|rice|dairy|groceries|food purchases?)\b",
    "waste": r"\b(waste|garbage|rubbish|refuse|landfill)\b",
    "laundry": r"\b(laundry|laundering|linen washing|dry cleaning)\b",
    "water": r"\b(water|wastewater|sewerage|nwsdb)\b",
}
EQUIPMENT = r"\b(repair|maintenance|installation|replacement|servicing|spare parts|hardware|equipment purchase|labour|labor)\b"


def review_reason(description: str):
    text = description.casefold()
    if re.search(EQUIPMENT, text):
        return "Equipment or maintenance expenditure is not an activity quantity. Review manually."
    if re.search(r"\b(charcoal|coal|firewood|wood pellet|activated carbon)\b", text) and re.search(r"\b(soap|shampoo|toothpaste|face mask|filter|cartridge|capsules?|pencil|pigment|colou?r|fabric|curtain|shirt|rack|machine|equipment|grill purchase|stove purchase)\b", text):
        return "Fuel-related product or equipment, not verified fuel consumption. Review manually."
    # Classifier is English-only; non-Latin-only descriptions cannot be assumed.
    if not re.search(r"[a-z]{2,}", text):
        return "No readable English activity description. Review manually."
    # Rice husk used as a fuel is not a rice purchase. This exception is
    # narrow: "rice and diesel" remains a mixed activity.
    food_text = re.sub(r"\b(?:rice|paddy) husk(?: fuel| briquettes?)?\b", "husk", text)
    categories = {category for category, pattern in ANCHORS.items()
                  if re.search(pattern, food_text if category == "food" else text)}
    if re.search(r"\b(and|plus|with|combined|mixed)\b", text):
        if categories.intersection({"fuel", "diesel", "petrol", "lpg", "kerosene"}) and re.search(r"\b(milk|curd|apple|pineapple|banana|mango|fish|eggs?|coconut oil|bread)\b", text):
            return "Mixed food and fuel activity. Split into distinct activity lines."
        solid = re.findall(r"\b(charcoal|coal|firewood|fuelwood|wood pellets?|biomass fuel|anguru|dara)\b", text)
        if len(set(solid)) > 1:
            return "Multiple solid fuel types detected. Split into distinct activity lines."
    if "electricity" in categories and re.search(r"\bgas\b", text) and "lpg" not in categories:
        return "Mixed utility or ambiguous gas description. Split into distinct activity lines."
    if len(categories) > 1:
        return "Multiple activity categories detected. Split into distinct activity lines."
    return None
