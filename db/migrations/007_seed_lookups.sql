-- ============================================================================
-- Project Arrow · Migration 007: Idempotent Reference & Lookup Seed Data
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 001_core_users_properties.sql (districts, sltda_categories),
--             002_monthly_data_evidence.sql (food_categories),
--             004_factors_and_results.sql (factor_versions, emission_factors)
-- Policy: Reference/lookup data ONLY — contains ZERO personal or hotel PII.
-- Notice: Food & emission factor numbers below are DRAFT PLACEHOLDERS pending
--         official client / SLSEA (Sri Lanka Sustainable Energy Authority) sign-off.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. All 25 Sri Lankan Districts & Official Provinces
-- ----------------------------------------------------------------------------
INSERT INTO districts (id, name, province) VALUES
    (1,  'Colombo',       'Western'),
    (2,  'Gampaha',       'Western'),
    (3,  'Kalutara',      'Western'),
    (4,  'Kandy',         'Central'),
    (5,  'Matale',        'Central'),
    (6,  'Nuwara Eliya',  'Central'),
    (7,  'Galle',         'Southern'),
    (8,  'Matara',        'Southern'),
    (9,  'Hambantota',    'Southern'),
    (10, 'Jaffna',        'Northern'),
    (11, 'Kilinochchi',   'Northern'),
    (12, 'Mannar',        'Northern'),
    (13, 'Mullaitivu',    'Northern'),
    (14, 'Vavuniya',      'Northern'),
    (15, 'Ampara',        'Eastern'),
    (16, 'Batticaloa',    'Eastern'),
    (17, 'Trincomalee',   'Eastern'),
    (18, 'Kurunegala',    'North Western'),
    (19, 'Puttalam',      'North Western'),
    (20, 'Anuradhapura',  'North Central'),
    (21, 'Polonnaruwa',   'North Central'),
    (22, 'Badulla',       'Uva'),
    (23, 'Monaragala',    'Uva'),
    (24, 'Ratnapura',     'Sabaragamuwa'),
    (25, 'Kegalle',       'Sabaragamuwa')
ON CONFLICT (name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Core SLTDA Accommodation Categories
-- ----------------------------------------------------------------------------
INSERT INTO sltda_categories (id, name, grade, code) VALUES
    (1,  'Tourist Hotel - 5 Star',     '5-Star',       'TH-5S'),
    (2,  'Tourist Hotel - 4 Star',     '4-Star',       'TH-4S'),
    (3,  'Tourist Hotel - 3 Star',     '3-Star',       'TH-3S'),
    (4,  'Tourist Hotel - 2 Star',     '2-Star',       'TH-2S'),
    (5,  'Tourist Hotel - 1 Star',     '1-Star',       'TH-1S'),
    (6,  'Boutique Hotel',             'Boutique',     'BH'),
    (7,  'Boutique Villa',             'Boutique',     'BV'),
    (8,  'Guest House',                'Standard',     'GH'),
    (9,  'Bungalow',                   'Standard',     'BG'),
    (10, 'Heritage Home',              'Heritage',     'HH'),
    (11, 'Homestay',                   'Homestay',     'HS'),
    (12, 'Rented Home / Apartment',    'Self-Catering','RH'),
    (13, 'Unregistered Accommodation', 'Unregistered', 'UNREG')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. 30 Sri Lankan Hospitality Food Purchase Categories
-- DRAFT PLACEHOLDER default_factor_kg_co2e values (kg CO2e per kg purchased)
-- — replace/confirm with client-approved LCA factors before production release.
-- ----------------------------------------------------------------------------
INSERT INTO food_categories (id, name, default_factor_kg_co2e) VALUES
    (1,  'White & Red Rice',                        2.7000),
    (2,  'Wheat Flour & Noodles',                   1.4000),
    (3,  'Bread & Bakery Products',                 1.6000),
    (4,  'Fresh Vegetables (Local)',                0.5000),
    (5,  'Root Vegetables & Potatoes',              0.4500),
    (6,  'Fresh Tropical Fruits',                   0.6000),
    (7,  'Leafy Greens & Herbs',                    0.4000),
    (8,  'Coconuts & Coconut Milk',                 0.8500),
    (9,  'Lentils & Pulses (Dhal / Chickpeas)',     1.2000),
    (10, 'Tofu, Soya & Plant Proteins',             2.0000),
    (11, 'Beef & Veal',                            27.0000),
    (12, 'Mutton & Lamb',                          24.0000),
    (13, 'Pork & Processed Pork',                   7.6000),
    (14, 'Chicken & Poultry',                       6.1000),
    (15, 'Fresh Marine Fish & Tuna',                5.4000),
    (16, 'Prawns, Crab & Shellfish',               11.8000),
    (17, 'Dried Fish & Maldive Fish',               8.5000),
    (18, 'Chicken Eggs',                            4.5000),
    (19, 'Fresh Milk & Buffalo Curd',               3.1000),
    (20, 'Cheese & Butter',                        13.5000),
    (21, 'Yogurt & Ice Cream',                      3.6000),
    (22, 'Cooking Oils (Coconut / Vegetable)',      3.8000),
    (23, 'Sugar & Jaggery (Kithul / Palm)',         1.8000),
    (24, 'Ceylon Tea (Black / Green)',              4.2000),
    (25, 'Coffee & Cocoa',                         16.5000),
    (26, 'Spices & Curry Powders',                  2.1000),
    (27, 'Condiments, Sauces & Pickles',            1.9000),
    (28, 'Nuts & Seeds (Cashew / Peanuts)',         2.8000),
    (29, 'Bottled Water & Soft Drinks',             0.4500),
    (30, 'Alcoholic Beverages (Beer / Wine / Spirits)', 1.5000)
ON CONFLICT (name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Starter Factor Version & Draft Emission Factors
-- DRAFT PLACEHOLDER values — verify against official SLSEA / CEB Grid Emission
-- Factor & IPCC/DEFRA guidelines before publishing production factor_versions.
-- ----------------------------------------------------------------------------
INSERT INTO factor_versions (version_number, name, description, published_at, is_active)
VALUES (
    1,
    'v1.0-draft-starter',
    'Starter draft placeholder emission factors for Sri Lankan hospitality MRV. Pending official client / SLSEA verification.',
    NOW(),
    TRUE
)
ON CONFLICT (version_number) DO NOTHING;

INSERT INTO emission_factors (
    version_id,
    activity_type,
    scope,
    unit,
    kg_co2e_per_unit,
    source,
    year,
    region
)
SELECT
    fv.id,
    seed.activity_type,
    seed.scope,
    seed.unit,
    seed.kg_co2e_per_unit,
    seed.source,
    seed.year,
    seed.region
FROM factor_versions AS fv
CROSS JOIN (
    VALUES
        ('grid_electricity',    'Scope 2', 'kWh', 0.580000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with SLSEA / CEB Grid Factor', 2025, 'Sri Lanka'),
        ('diesel',              'Scope 1', 'L',   2.680000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with IPCC / DEFRA',          2025, 'Sri Lanka'),
        ('petrol',              'Scope 1', 'L',   2.310000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with IPCC / DEFRA',          2025, 'Sri Lanka'),
        ('kerosene',            'Scope 1', 'L',   2.540000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with IPCC / DEFRA',          2025, 'Sri Lanka'),
        ('lpg',                 'Scope 1', 'kg',  2.983000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with IPCC / DEFRA',          2025, 'Sri Lanka'),
        ('water_supply',        'Scope 3', 'm3',  0.344000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with NWSDB / DEFRA',         2025, 'Sri Lanka'),
        ('landfill_food_waste', 'Scope 3', 'kg',  0.627000::NUMERIC(16, 6), 'DRAFT PLACEHOLDER - Verify with IPCC / DEFRA',          2025, 'Sri Lanka')
) AS seed (activity_type, scope, unit, kg_co2e_per_unit, source, year, region)
WHERE fv.version_number = 1
ON CONFLICT (version_id, activity_type, unit) DO NOTHING;
