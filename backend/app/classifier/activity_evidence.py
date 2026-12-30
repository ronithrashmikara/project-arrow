"""V9 positive activity-evidence gate for the main classifier API.
No factor approvals or model changes. Rejects missing/ambiguous evidence before
a statistical score can authorize an activity suggestion.
"""
import re
from app.classifier.guards import ANCHORS, review_reason
from app.classifier.item_matching import FOOD_PATTERN, fuel_identity, normalized, SPECIFIC_FUELS

# Narrow, explicit variants from reviewed activity vocabulary, not arbitrary
# fuzzy matching. New terms can be added after review.
EXTRA = {
    "electricity": r"\b(electric power|grid energy|electric meter|power meter|ce8 electr1city|electr1city)\b",
    "diesel": r"\b(diese1|diesel)\b",
    "petrol": r"\b(petro1|unleaded)\b",
    "lpg": r"\b(l p g|lp gas|gas cylinder|litro|laugfs)\b",
    "kerosene": r"\b(ker0sene|kerosine)\b",
    "food": r"\b(poultry|grocery|groceries|food|vegitable|frut|eggplant|lentils?|mushrooms?|cucumber|seafood|sea fish|tuna|turkey meat)\b",
    "waste": r"\b(rubb1sh|composting|recycling|recycled|landfilled|waste disposal|composting service)\b",
    "laundry": r"\b(laund ry|towel washing|linen cleaning|linen wash|laundry service|bed sheet washing|uniform washing|duvet washing)\b",
    "water": r"\b(n w s d b|w ater|wastewater|water supply|sewerage|sewage)\b",
    "fuel": r"\b(natural gas|natural gas liquids|petroleum coke|residual fuel oil|ethane|biomass|wood waste|wood chips?|rice husk|bagasse)\b",
}
# Explicit non-activity contexts also reject known overlapping product words
# (e.g. Apple phone, Orange SIM). No personal-name directory is needed.
NON_ACTIVITY = re.compile(r"\b(iphone|ipad|macbook|smartphone|laptop|mobile phone|phone case|sim card|software|subscription|passport|visa application|flight ticket|country name|person name|my name is|name of country|capital city|tour package|hotel booking|office stationery|beer glass|wine glass|bottle opener|beer bottle deposit|empty beer bottles|glass beer bottle|wine rack|kottu machine|kottu blade|rice cooker|coffee machine|tea cup|tea pot|shampoo|soap|perfume|scented|colou?r(?:ed)? dress|bottled drinking water|mineral water|bottled water|menu printing)\b")
AMBIGUOUS_STANDALONE = {"turkey", "chile", "georgia", "jordan", "chad", "guinea", "orange mobile", "apple inc", "gin company", "ale software"}
# Some standalone labels are genuinely valid foods as well as non-food words.
# For those labels ask for item context rather than trusting the model.
# A single discarded food activity is waste treatment, not food purchasing.
# Full-match only: mixed purchases, utilities and other text still abstain.
FOOD_WASTE_DISPOSAL = re.compile(
    r"(?:hotel |kitchen )?food waste (?:sent to |disposed of at |to )landfill"
)


def canonical_activity(description):
    text = normalized(description)
    if FOOD_WASTE_DISPOSAL.fullmatch(text):
        return "waste sent to landfill"
    return description


def activity_evidence(description):
    description = canonical_activity(description)
    text=normalized(description)
    if not text or NON_ACTIVITY.search(text) or text in AMBIGUOUS_STANDALONE:
        return set(), "No unambiguous emission activity identified. Enter the actual item or activity."
    reason=review_reason(description)
    if reason:
        return set(), reason
    cats={k for k,p in ANCHORS.items() if re.search(p,text)}
    cats.update(k for k,p in EXTRA.items() if re.search(p,text))
    fuel=fuel_identity(description)
    if fuel:
        cats.add(fuel if fuel in SPECIFIC_FUELS else "fuel")
    # Use whole food phrases, not partial character-gram matches.
    # Coconut/rice fuel is handled by its explicit fuel identity.
    food_text=re.sub(r"\b(?:coconut shell|coconut husk|coconut charcoal|rice husk|paddy husk|pol katu anguru)\b"," ",text) if fuel else text
    if FOOD_PATTERN.search(food_text):
        cats.add("food")
    if fuel and re.search(r"\b(?:rice|paddy) husk\b",text) and not FOOD_PATTERN.search(food_text):
        cats.discard("food")
    # Coconut water as purchased beverage is not a water-utility activity.
    if re.search(r"\b(?:coconut water|king coconut water)\b",text) and not re.search(r"\b(bill|meter|utility|pumping|sewerage|nwsdb)\b",text):
        cats.discard("water")
    # Generic fuel terms in a specific fuel description must not cause a
    # second class unless a different explicit fuel is also present.
    if fuel in SPECIFIC_FUELS and "fuel" in cats and not re.search(EXTRA["fuel"],text) and not re.search(ANCHORS["fuel"],text):
        cats.discard("fuel")
    if not cats:
        return set(), "No known emission activity or item found. Names, countries and unrelated text require manual review."
    if len(cats)>1:
        return set(), "Multiple or ambiguous activity types. Enter a single explicit activity."
    return cats, None

def guarded_prediction(description, predictor):
    cats, reason=activity_evidence(description)
    if not cats:
        return {"category":None,"suggested_category":"unknown","confidence":None,"margin":None,
                "alternatives":[],"guard_reason":reason,"score_status":"NOT_SCORED"}
    prediction=dict(predictor(canonical_activity(description)))
    if prediction.get("category") and prediction["category"] not in cats:
        prediction.update(category=None,guard_reason="Model suggestion conflicts with the explicit activity evidence. Review manually.")
    prediction["score_status"]="UNCALIBRATED_MODEL_SCORE" if prediction.get("category") else "REVIEW_REQUIRED"
    return prediction
