"""Conservative review rules, independent of statistical model confidence."""
import re

# Only strong category evidence participates; e.g. food waste is not food purchases.
ANCHORS = {
    "electricity": r"\b(electricity|electrical energy|grid power|kwh|ceb|leco)\b",
    "diesel": r"\b(diesel|gas oil)\b",
    "petrol": r"\b(petrol|gasoline|motor spirit)\b",
    "lpg": r"\b(lpg|propane|butane|cooking gas|liquefied petroleum gas)\b",
    "kerosene": r"\b(kerosene|paraffin)\b",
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
    # Classifier is English-only; non-Latin-only descriptions cannot be assumed.
    if not re.search(r"[a-z]{2,}", text):
        return "No readable English activity description. Review manually."
    categories = {category for category, pattern in ANCHORS.items() if re.search(pattern, text)}
    if "electricity" in categories and re.search(r"\bgas\b", text) and "lpg" not in categories:
        return "Mixed utility or ambiguous gas description. Split into distinct activity lines."
    if len(categories) > 1:
        return "Multiple activity categories detected. Split into distinct activity lines."
    return None
