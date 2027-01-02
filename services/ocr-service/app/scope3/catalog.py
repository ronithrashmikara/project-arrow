"""Starter Sri Lankan hospitality food purchase categories.

Mirrors the 30 reference rows seeded in db/migrations/007_seed_lookups.sql
(draft placeholder kg CO2e/kg values pending client confirmation).
"""

from typing import Dict, List
from app.schemas.scope3 import FoodCategoryItem

FOOD_CATEGORIES: List[FoodCategoryItem] = [
    FoodCategoryItem(id=1, name="White & Red Rice", default_factor_kg_co2e=2.7000),
    FoodCategoryItem(id=2, name="Wheat Flour & Noodles", default_factor_kg_co2e=1.4000),
    FoodCategoryItem(id=3, name="Bread & Bakery Products", default_factor_kg_co2e=1.6000),
    FoodCategoryItem(id=4, name="Fresh Vegetables (Local)", default_factor_kg_co2e=0.5000),
    FoodCategoryItem(id=5, name="Root Vegetables & Potatoes", default_factor_kg_co2e=0.4500),
    FoodCategoryItem(id=6, name="Fresh Tropical Fruits", default_factor_kg_co2e=0.6000),
    FoodCategoryItem(id=7, name="Leafy Greens & Herbs", default_factor_kg_co2e=0.4000),
    FoodCategoryItem(id=8, name="Coconuts & Coconut Milk", default_factor_kg_co2e=0.8500),
    FoodCategoryItem(id=9, name="Lentils & Pulses (Dhal / Chickpeas)", default_factor_kg_co2e=1.2000),
    FoodCategoryItem(id=10, name="Tofu, Soya & Plant Proteins", default_factor_kg_co2e=2.0000),
    FoodCategoryItem(id=11, name="Beef & Veal", default_factor_kg_co2e=27.0000),
    FoodCategoryItem(id=12, name="Mutton & Lamb", default_factor_kg_co2e=24.0000),
    FoodCategoryItem(id=13, name="Pork & Processed Pork", default_factor_kg_co2e=7.6000),
    FoodCategoryItem(id=14, name="Chicken & Poultry", default_factor_kg_co2e=6.1000),
    FoodCategoryItem(id=15, name="Fresh Marine Fish & Tuna", default_factor_kg_co2e=5.4000),
    FoodCategoryItem(id=16, name="Prawns, Crab & Shellfish", default_factor_kg_co2e=11.8000),
    FoodCategoryItem(id=17, name="Dried Fish & Maldive Fish", default_factor_kg_co2e=8.5000),
    FoodCategoryItem(id=18, name="Chicken Eggs", default_factor_kg_co2e=4.5000),
    FoodCategoryItem(id=19, name="Fresh Milk & Buffalo Curd", default_factor_kg_co2e=3.1000),
    FoodCategoryItem(id=20, name="Cheese & Butter", default_factor_kg_co2e=13.5000),
    FoodCategoryItem(id=21, name="Yogurt & Ice Cream", default_factor_kg_co2e=3.6000),
    FoodCategoryItem(id=22, name="Cooking Oils (Coconut / Vegetable)", default_factor_kg_co2e=3.8000),
    FoodCategoryItem(id=23, name="Sugar & Jaggery (Kithul / Palm)", default_factor_kg_co2e=1.8000),
    FoodCategoryItem(id=24, name="Ceylon Tea (Black / Green)", default_factor_kg_co2e=4.2000),
    FoodCategoryItem(id=25, name="Coffee & Cocoa", default_factor_kg_co2e=16.5000),
    FoodCategoryItem(id=26, name="Spices & Curry Powders", default_factor_kg_co2e=2.1000),
    FoodCategoryItem(id=27, name="Condiments, Sauces & Pickles", default_factor_kg_co2e=1.9000),
    FoodCategoryItem(id=28, name="Nuts & Seeds (Cashew / Peanuts)", default_factor_kg_co2e=2.8000),
    FoodCategoryItem(id=29, name="Bottled Water & Soft Drinks", default_factor_kg_co2e=0.4500),
    FoodCategoryItem(id=30, name="Alcoholic Beverages (Beer / Wine / Spirits)", default_factor_kg_co2e=1.5000),
]

FOOD_CATEGORY_BY_ID: Dict[int, FoodCategoryItem] = {item.id: item for item in FOOD_CATEGORIES}
