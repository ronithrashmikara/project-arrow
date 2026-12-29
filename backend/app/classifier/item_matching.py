"""Conservative identity matching for advisory approved factor candidates.
No emission values or automatic approvals. Missing identity means no candidate.
"""
import re
from app.classifier.expanded_vocabulary import FOOD_TERMS_V9


def normalized(text):
    return " ".join(re.findall(r"[a-z0-9]+", str(text).casefold()))


FUEL_PATTERNS = (
    ("coconut_charcoal", r"\b(coconut shell charcoal|coconut charcoal|pol katu anguru|pol katu charcoal)\b"),
    ("charcoal_briquettes", r"\bcharcoal briquettes?\b"),
    ("charcoal", r"\b(charcoal|anguru)\b"),
    ("wood_pellets", r"\bwood pellets?\b"),
    ("wood_briquettes", r"\bwood briquettes?\b"),
    ("sawdust_briquettes", r"\bsawdust briquettes?\b"),
    ("rice_husk", r"\b(rice husk|paddy husk|husk briquettes?)\b"),
    ("bagasse", r"\bbagasse\b"),
    ("coconut_husk", r"\bcoconut husk\b"),
    ("coconut_shell", r"\bcoconut shell (fuel|briquettes?)\b"),
    ("firewood", r"\b(firewood|fuelwood|wood fuel|wood logs|dara)\b"),
    ("wood_chips", r"\bwood chips?\b"),
    ("anthracite", r"\banthracite\b"),
    ("subbituminous", r"\bsubbituminous\b"),
    ("bituminous", r"\bbituminous\b"),
    ("lignite", r"\b(lignite|brown coal)\b"),
    ("coal_briquettes", r"\bcoal briquettes?\b"),
    ("coal", r"\bcoal\b"),
)
SPECIFIC_FUELS = {
    "diesel": r"\b(diesel|gas oil)\b",
    "petrol": r"\b(petrol|gasoline|motor spirit)\b",
    "lpg": r"\b(lpg|propane|butane|cooking gas|liquefied petroleum gas|litro|laugfs)\b",
    "kerosene": r"\b(kerosene|paraffin)\b",
}


def fuel_identity(text):
    text = normalized(text)
    specific = [k for k, pattern in SPECIFIC_FUELS.items() if re.search(pattern, text)]
    solid_hits = re.findall(r"\b(charcoal|coal|firewood|fuelwood|wood pellets?|biomass fuel|anguru|dara)\b", text)
    if len(set(solid_hits)) > 1 and re.search(r"\b(and|plus|with|mixed|combined)\b", text):
        return None
    solid = next((k for k, pattern in FUEL_PATTERNS if re.search(pattern, text)), None)
    if len(specific) > 1 or (specific and solid):
        return None
    return specific[0] if specific else solid


FOOD_TERMS = ('unroasted curry powder', 'roasted curry powder', 'desiccated coconut', 'blue swimmer crab', 'chicken drumstick', 'ambarella leaves', 'boneless chicken', 'curd and treacle', 'karapinch leaves', 'karutha kolomban', 'keeri samba rice', 'seer fish steaks', 'skinless chicken', 'traditional rice', 'wood apple juice', 'broiler chicken', 'button mushroom', 'canned mackerel', 'canned sardines', 'ceylon cinnamon', 'chicken gizzard', 'chicken nuggets', 'chicken sausage', 'cinnamon sticks', 'coriander seeds', 'evaporated milk', 'freshwater fish', 'fruit preserves', 'full cream milk', 'jackfruit seeds', 'oyster mushroom', 'pineapple juice', 'turmeric powder', 'unsalted butter', 'village chicken', 'yard long beans', 'young jackfruit', 'alligator pear', 'banana blossom', 'cheddar cheese', 'chicken breast', 'coconut sambol', 'condensed milk', 'drumstick pods', 'dry red chilli', 'flavoured milk', 'grated coconut', 'instant coffee', 'karthakolomban', 'kathurumurunga', 'kithul jaggery', 'kithul treacle', 'kurakkan flour', 'pachchaperumal', 'palmyrah fruit', 'parboiled rice', 'ripe jackfruit', 'string hoppers', 'tamarind paste', 'tender coconut', 'whipping cream', 'white raw rice', 'yellowfin tuna', 'chicken liver', 'chicken mince', 'chicken thigh', 'chicken wings', 'chilli flakes', 'chilli powder', 'coconut cream', 'custard apple', 'finger millet', 'lagoon prawns', 'mustard seeds', 'pandan leaves', 'passion fruit', 'skipjack tuna', 'sunflower oil', 'vegetable oil', 'whole chicken', 'willard mango', 'ambul banana', 'ash plantain', 'bakery rolls', 'basmati rice', 'beef sausage', 'bitter gourd', 'black pepper', 'bottle gourd', 'buffalo curd', 'buffalo milk', 'canned fruit', 'chilli sauce', 'cocoa powder', 'coconut milk', 'coffee beans', 'corn kernels', 'cream cheese', 'curry leaves', 'curry powder', 'dragon fruit', 'dried chilli', 'dried sprats', 'embul banana', 'fish fillets', 'game chicken', 'green chilli', 'kalu heenati', 'king coconut', 'koththamalli', 'maldive fish', 'orange juice', 'plain yogurt', 'pork sausage', 'rathu kakulu', 'red raw rice', 'sardine fish', 'seeni banana', 'seeni sambol', 'sesame paste', 'sesame seeds', 'spring onion', 'sweet orange', 'sweet potato', 'tiger prawns', 'tomato sauce', 'vanilla pods', 'white pepper', 'winged beans', 'ambul kesel', 'bada iringu', 'brown sugar', 'cashew nuts', 'cauliflower', 'coconut oil', 'cooking oil', 'dried beans', 'fresh cream', 'frozen fish', 'fruit juice', 'green apple', 'green beans', 'karabu nati', 'keeri samba', 'kithul pani', 'kohila dalu', 'kuruluthuda', 'madathawalu', 'masoor dhal', 'milk powder', 'mint leaves', 'mukunuwenna', 'mullet fish', 'peppercorns', 'pol vinegar', 'pomegranate', 'rata kadala', 'red lentils', 'red snapper', 'ridge gourd', 'seafood mix', 'seeni kesel', 'snake gourd', 'sudu kakulu', 'tuna chunks', 'tuna flakes', 'turkey meat', 'wheat flour', 'bael fruit', 'barramundi', 'beef cubes', 'beef liver', 'beef mince', 'beef steak', 'betti amba', 'black gram', 'bollo fish', 'breadfruit', 'brown eggs', 'buttermilk', 'ceylon tea', 'cuttlefish', 'dried fish', 'fresh corn', 'fresh milk', 'fruit pulp', 'gram flour', 'green gram', 'green peas', 'kakulu hal', 'karapincha', 'katu anoda', 'kesel muwa', 'kiri samba', 'kohila ala', 'kottu roti', 'lemongrass', 'long beans', 'lotus root', 'lunu miris', 'malu miris', 'mangosteen', 'milk cream', 'miris kudu', 'modha fish', 'mozzarella', 'mung beans', 'mung kavum', 'pasi fruit', 'pol sambol', 'pork belly', 'pork mince', 'quail eggs', 'quail meat', 'rathambala', 'rathu lunu', 'rice flour', 'rose apple', 'samba rice', 'sapathilla', 'sesame oil', 'set yogurt', 'soya beans', 'star anise', 'star fruit', 'strawberry', 'tea leaves', 'thebu kola', 'thora fish', 'umbalakada', 'vermicelli', 'watalappam', 'watermelon', 'white eggs', 'white nadu', 'wood apple', 'alu kesel', 'ambarella', 'amu miris', 'biththara', 'black tea', 'chickpeas', 'chocolate', 'coriander', 'duck meat', 'fenugreek', 'fish buns', 'goat meat', 'gotu kola', 'green tea', 'harak mas', 'ice cream', 'indi appa', 'jackfruit', 'jam fruit', 'kamaranga', 'kelawalla', 'kiri piti', 'kolikuttu', 'kukul mas', 'kumbalawa', 'kumbalawo', 'loku lunu', 'meatballs', 'milk rice', 'nadu rice', 'nelum ala', 'olive oil', 'pineapple', 'pork loin', 'red apple', 'red onion', 'reef fish', 'sapodilla', 'scad fish', 'seer fish', 'siyambala', 'skim milk', 'soy sauce', 'soya meat', 'sudu lunu', 'thalapath', 'thunapaha', 'tuna loin', 'bandakka', 'bay leaf', 'beetroot', 'biscuits', 'broccoli', 'capsicum', 'cardamom', 'cinnamon', 'cow curd', 'cow milk', 'crackers', 'cucumber', 'dry fish', 'gal malu', 'gammiris', 'garcinia', 'gas labu', 'gawa mas', 'goat mas', 'gotukola', 'hal piti', 'halmasso', 'halmessa', 'kakuluwo', 'kangkung', 'karawala', 'karawila', 'kiri ala', 'kiribath', 'kukulmas', 'kurakkan', 'lovilovi', 'ma karal', 'macaroni', 'mackerel', 'mandarin', 'manyokka', 'mee kiri', 'mud crab', 'palm oil', 'pol kiri', 'pol thel', 'rambutan', 'red nadu', 'sailfish', 'sausages', 'sea salt', 'semolina', 'shallots', 'suwandel', 'tamarind', 'thakkali', 'thambili', 'thampala', 'thibbatu', 'thilapia', 'trevally', 'turmeric', 'wattakka', 'wetakolu', 'almonds', 'anamalu', 'avocado', 'basmati', 'bathala', 'bithara', 'brinjal', 'cabbage', 'carrots', 'cassava', 'catfish', 'chicken', 'coconut', 'dambala', 'elabatu', 'elu mas', 'grouper', 'herring', 'hoppers', 'hurulla', 'jaggery', 'kankung', 'kos ata', 'kurundu', 'lettuce', 'mun ata', 'murunga', 'mussels', 'niwithi', 'noodles', 'octopus', 'oregano', 'oysters', 'parippu', 'pathola', 'peanuts', 'pipinna', 'pumpkin', 'raisins', 'sadikka', 'soursop', 'spinach', 'tembili', 'tilapia', 'treacle', 'uru mas', 'vinegar', 'walnuts', 'wambatu', 'yoghurt', 'aggala', 'annasi', 'balaya', 'banana', 'barley', 'bonchi', 'butter', 'carrot', 'celery', 'cheese', 'cloves', 'coffee', 'cowpea', 'enasal', 'fennel', 'garlic', 'ginger', 'goraka', 'grapes', 'hakuru', 'halapa', 'inguru', 'innala', 'kadala', 'kankun', 'kekiri', 'kohila', 'komadu', 'lawulu', 'maduru', 'mangus', 'manioc', 'mutton', 'nutmeg', 'orange', 'paneer', 'papaya', 'potato', 'prawns', 'quinoa', 'radish', 'salaya', 'salmon', 'sarana', 'shrimp', 'sprats', 'suduru', 'thosai', 'tomato', 'uluhal', 'ulundu', 'veralu', 'waraka', 'yogurt', 'aluwa', 'anoda', 'apple', 'bacon', 'basil', 'bread', 'clams', 'cream', 'cumin', 'dallo', 'dates', 'della', 'delum', 'divul', 'dodam', 'guava', 'honey', 'jambu', 'kaupi', 'kavum', 'kesel', 'kokis', 'leeks', 'lemon', 'linna', 'maize', 'mango', 'melon', 'naran', 'onion', 'papol', 'paraw', 'pasta', 'pittu', 'polos', 'rampe', 'samba', 'seeni', 'squid', 'sugar', 'thala', 'amba', 'appa', 'asmi', 'batu', 'beef', 'beli', 'buns', 'cake', 'crab', 'curd', 'dehi', 'dhal', 'eggs', 'fish', 'ghee', 'idli', 'isso', 'kaha', 'kaju', 'kiri', 'labu', 'lamb', 'lime', 'lunu', 'mace', 'malu', 'midi', 'milk', 'nadu', 'oats', 'okra', 'paan', 'pear', 'pera', 'piti', 'pork', 'rabu', 'rice', 'roti', 'salt', 'sera', 'taro', 'tofu', 'wela', 'aba', 'alu', 'dal', 'del', 'egg', 'hal', 'ham', 'jam', 'kos', 'pol', 'tea')
ALIASES = {'brinjal': 'brinjal', 'wambatu': 'brinjal', 'batu': 'brinjal', 'bitter gourd': 'bitter gourd', 'karawila': 'bitter gourd', 'snake gourd': 'snake gourd', 'pathola': 'snake gourd', 'winged beans': 'winged beans', 'dambala': 'winged beans', 'gotukola': 'gotukola', 'gotu kola': 'gotukola', 'pineapple': 'pineapple', 'annasi': 'pineapple', 'king coconut': 'king coconut', 'thambili': 'king coconut', 'tembili': 'king coconut', 'coconut': 'coconut', 'pol': 'coconut', 'wood apple': 'wood apple', 'divul': 'wood apple', 'mango': 'mango', 'amba': 'mango', 'banana': 'banana', 'kesel': 'banana', 'yellowfin tuna': 'yellowfin tuna', 'kelawalla': 'yellowfin tuna', 'skipjack tuna': 'skipjack tuna', 'balaya': 'skipjack tuna', 'sailfish': 'sailfish', 'thalapath': 'sailfish', 'prawns': 'prawns', 'isso': 'prawns', 'shrimp': 'prawns', 'chicken': 'chicken', 'kukul mas': 'chicken', 'kukulmas': 'chicken', 'beef': 'beef', 'gawa mas': 'beef', 'harak mas': 'beef', 'mutton': 'mutton', 'elu mas': 'mutton', 'goat meat': 'mutton', 'goat mas': 'mutton', 'pork': 'pork', 'uru mas': 'pork', 'eggs': 'eggs', 'egg': 'eggs', 'biththara': 'eggs', 'bithara': 'eggs', 'dhal': 'dhal', 'dal': 'dhal', 'parippu': 'dhal', 'curry leaves': 'curry leaves', 'karapincha': 'curry leaves', 'karapinch leaves': 'curry leaves', 'pandan leaves': 'pandan leaves', 'rampe': 'pandan leaves', 'buffalo curd': 'buffalo curd', 'mee kiri': 'buffalo curd', 'coconut oil': 'coconut oil', 'pol thel': 'coconut oil', 'coconut milk': 'coconut milk', 'pol kiri': 'coconut milk'}
ALIASES.update({"apples":"apple","pineapples":"pineapple","bananas":"banana",
                "mangoes":"mango","coconuts":"coconut","carrots":"carrot",
                "onions":"onion","potatoes":"potato","tomatoes":"tomato",
                "papayas":"papaya","guavas":"guava","strawberries":"strawberry",
                "prawn":"prawns","shrimp":"prawns"})
# Longest phrase wins, so coconut oil never matches raw coconut and pineapple
# never matches apple. No fallback to generic category or guesses.
FOOD_PHRASES = tuple(sorted(set(FOOD_TERMS) | set(ALIASES) | set(FOOD_TERMS_V9), key=lambda t: (-len(t), t)))
FOOD_PATTERN = re.compile(r"\b(?:" + "|".join(re.escape(term) for term in FOOD_PHRASES) + r")\b")


def food_identity(text):
    hits = [ALIASES.get(m.group(0), m.group(0)) for m in FOOD_PATTERN.finditer(normalized(text))]
    unique = set(hits)
    return hits[0] if len(unique) == 1 else None


def compatible_identity(category, row, description):
    # Primary name and code must not conflict. A code alone is useful, e.g. BEEF.
    name = row.get("factor_name", "")
    code = row.get("factor_code", "")
    if category == "food":
        classifier = food_identity
    elif category in ("fuel", *SPECIFIC_FUELS):
        classifier = fuel_identity
    else:
        return True
    request = classifier(description)
    by_name, by_code = classifier(name), classifier(code)
    if category == "food" and request in FOOD_TERMS_V9:
        # No new inferred ingredient or compound-product factors. Exact label only.
        if normalized(name) != request and normalized(code) != request:
            return False
    if not request or (by_name and by_code and by_name != by_code):
        return False
    factor = by_name or by_code
    if category in SPECIFIC_FUELS and request != category:
        # Non-explicit OCR variations retain prior category logic only when
        # matching a known specific fuel factor by the learned category.
        return False
    return factor == request
