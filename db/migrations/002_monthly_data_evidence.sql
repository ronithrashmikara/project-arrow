-- ============================================================================
-- Project Arrow · Migration 002: Monthly Submissions, Resource Data & Evidence
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 001_core_users_properties.sql (properties, users)
-- Idempotent: Safe to re-run without destroying existing objects.
-- Note: Every property-scoped table carries a non-null property_id FK for RLS.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. water_meters
-- Physical water meters registered to a property (NWSDB mains, boreholes, etc.).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS water_meters (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id  UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    name         VARCHAR(128) NOT NULL,
    source       VARCHAR(32) NOT NULL DEFAULT 'nwsdb',
    meter_number VARCHAR(64),
    max_reading  NUMERIC(14, 3),
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_water_meters_source CHECK (
        source IN ('nwsdb', 'borehole', 'well', 'bowser', 'rainwater', 'desalination', 'sub_meter', 'other')
    ),
    CONSTRAINT chk_water_meters_max_reading CHECK (
        max_reading IS NULL OR max_reading > 0
    )
);

CREATE INDEX IF NOT EXISTS idx_water_meters_property_id ON water_meters (property_id);
CREATE INDEX IF NOT EXISTS idx_water_meters_is_active ON water_meters (is_active);
CREATE INDEX IF NOT EXISTS idx_water_meters_created_at ON water_meters (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. monthly_submissions
-- One reporting cycle per property per calendar month (period = YYYY-MM-01).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS monthly_submissions (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id      UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    period           DATE NOT NULL,
    guest_nights     INT NOT NULL DEFAULT 0,
    guests           INT NOT NULL DEFAULT 0,
    employees        INT NOT NULL DEFAULT 0,
    delegate_days    INT NOT NULL DEFAULT 0,
    status           VARCHAR(32) NOT NULL DEFAULT 'draft',
    completeness_pct NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    submitted_by     UUID REFERENCES users (id) ON DELETE SET NULL,
    submitted_at     TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_monthly_submissions_property_period UNIQUE (property_id, period),
    CONSTRAINT chk_monthly_submissions_guest_nights CHECK (guest_nights >= 0),
    CONSTRAINT chk_monthly_submissions_guests CHECK (guests >= 0),
    CONSTRAINT chk_monthly_submissions_employees CHECK (employees >= 0),
    CONSTRAINT chk_monthly_submissions_delegate_days CHECK (delegate_days >= 0),
    CONSTRAINT chk_monthly_submissions_completeness CHECK (
        completeness_pct >= 0.00 AND completeness_pct <= 100.00
    ),
    CONSTRAINT chk_monthly_submissions_status CHECK (
        status IN ('draft', 'in_progress', 'submitted', 'under_review', 'verified', 'rejected', 'locked')
    )
);

CREATE INDEX IF NOT EXISTS idx_monthly_submissions_property_id ON monthly_submissions (property_id);
CREATE INDEX IF NOT EXISTS idx_monthly_submissions_period ON monthly_submissions (period DESC);
CREATE INDEX IF NOT EXISTS idx_monthly_submissions_status ON monthly_submissions (status);
CREATE INDEX IF NOT EXISTS idx_monthly_submissions_submitted_by ON monthly_submissions (submitted_by);
CREATE INDEX IF NOT EXISTS idx_monthly_submissions_created_at ON monthly_submissions (created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. energy_entries
-- Electricity, LPG, generator diesel, and transport fuel consumption entries.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS energy_entries (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id   UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    fuel_type     VARCHAR(48) NOT NULL,
    quantity      NUMERIC(14, 4) NOT NULL,
    unit          VARCHAR(24) NOT NULL,
    cylinder_kg   NUMERIC(6, 2),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_energy_entries_fuel_type CHECK (
        fuel_type IN (
            'grid_electricity', 'solar_pv', 'lpg', 'diesel_generator',
            'diesel_transport', 'petrol', 'biomass', 'kerosene', 'furnace_oil', 'other'
        )
    ),
    CONSTRAINT chk_energy_entries_quantity CHECK (quantity >= 0),
    CONSTRAINT chk_energy_entries_unit CHECK (
        unit IN ('kWh', 'MWh', 'L', 'kg', 'cylinders', 'm3', 'tonnes')
    ),
    CONSTRAINT chk_energy_entries_cylinder_kg CHECK (
        cylinder_kg IS NULL OR cylinder_kg > 0
    )
);

CREATE INDEX IF NOT EXISTS idx_energy_entries_submission_id ON energy_entries (submission_id);
CREATE INDEX IF NOT EXISTS idx_energy_entries_property_id ON energy_entries (property_id);
CREATE INDEX IF NOT EXISTS idx_energy_entries_fuel_type ON energy_entries (fuel_type);
CREATE INDEX IF NOT EXISTS idx_energy_entries_created_at ON energy_entries (created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. water_entries
-- Monthly water meter readings and derived volume in cubic meters (m3).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS water_entries (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id    UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id      UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    meter_id         UUID REFERENCES water_meters (id) ON DELETE SET NULL,
    previous_reading NUMERIC(14, 3),
    current_reading  NUMERIC(14, 3),
    volume_m3        NUMERIC(14, 4) NOT NULL,
    is_rollover      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_water_entries_previous_reading CHECK (
        previous_reading IS NULL OR previous_reading >= 0
    ),
    CONSTRAINT chk_water_entries_current_reading CHECK (
        current_reading IS NULL OR current_reading >= 0
    ),
    CONSTRAINT chk_water_entries_volume_m3 CHECK (volume_m3 >= 0),
    CONSTRAINT chk_water_entries_reading_order CHECK (
        is_rollover = TRUE
        OR previous_reading IS NULL
        OR current_reading IS NULL
        OR current_reading >= previous_reading
    )
);

CREATE INDEX IF NOT EXISTS idx_water_entries_submission_id ON water_entries (submission_id);
CREATE INDEX IF NOT EXISTS idx_water_entries_property_id ON water_entries (property_id);
CREATE INDEX IF NOT EXISTS idx_water_entries_meter_id ON water_entries (meter_id);
CREATE INDEX IF NOT EXISTS idx_water_entries_created_at ON water_entries (created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. waste_entries
-- Solid and organic waste streams tracked by disposal/diversion route.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS waste_entries (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id  UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id    UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    stream         VARCHAR(48) NOT NULL,
    disposal_route VARCHAR(48) NOT NULL,
    quantity_kg    NUMERIC(14, 4) NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_waste_entries_stream CHECK (
        stream IN (
            'organic', 'food', 'plastic', 'glass', 'paper_cardboard',
            'metal', 'e_waste', 'hazardous', 'general_mixed', 'garden', 'other'
        )
    ),
    CONSTRAINT chk_waste_entries_disposal_route CHECK (
        disposal_route IN (
            'composting', 'biogas', 'recycling', 'reuse_donation',
            'municipal_landfill', 'incineration', 'licensed_contractor', 'other'
        )
    ),
    CONSTRAINT chk_waste_entries_quantity_kg CHECK (quantity_kg >= 0)
);

CREATE INDEX IF NOT EXISTS idx_waste_entries_submission_id ON waste_entries (submission_id);
CREATE INDEX IF NOT EXISTS idx_waste_entries_property_id ON waste_entries (property_id);
CREATE INDEX IF NOT EXISTS idx_waste_entries_stream ON waste_entries (stream);
CREATE INDEX IF NOT EXISTS idx_waste_entries_created_at ON waste_entries (created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. food_categories
-- Reference food procurement categories and default emission factors (kg CO2e/kg).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS food_categories (
    id                     INT PRIMARY KEY,
    name                   VARCHAR(100) NOT NULL UNIQUE,
    default_factor_kg_co2e NUMERIC(10, 4) NOT NULL,

    CONSTRAINT chk_food_categories_factor CHECK (default_factor_kg_co2e >= 0)
);

-- ----------------------------------------------------------------------------
-- 7. food_purchases
-- Scope 3 food procurement weights linked to a monthly submission.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS food_purchases (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id   UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    category_id   INT NOT NULL REFERENCES food_categories (id) ON DELETE RESTRICT,
    quantity_kg   NUMERIC(14, 4) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_food_purchases_quantity_kg CHECK (quantity_kg >= 0)
);

CREATE INDEX IF NOT EXISTS idx_food_purchases_submission_id ON food_purchases (submission_id);
CREATE INDEX IF NOT EXISTS idx_food_purchases_property_id ON food_purchases (property_id);
CREATE INDEX IF NOT EXISTS idx_food_purchases_category_id ON food_purchases (category_id);
CREATE INDEX IF NOT EXISTS idx_food_purchases_created_at ON food_purchases (created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. evidence
-- Uploaded supporting documents (utility bills, receipts, meter photos)
-- with SHA-256 file hashes and extracted JSON metadata.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evidence (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id   UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    file_url      TEXT NOT NULL,
    file_hash     VARCHAR(64) NOT NULL,
    ocr_values    JSONB NOT NULL DEFAULT '{}'::jsonb,
    uploaded_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_submission_id ON evidence (submission_id);
CREATE INDEX IF NOT EXISTS idx_evidence_property_id ON evidence (property_id);
CREATE INDEX IF NOT EXISTS idx_evidence_file_hash ON evidence (file_hash);
CREATE INDEX IF NOT EXISTS idx_evidence_uploaded_by ON evidence (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_evidence_uploaded_at ON evidence (uploaded_at DESC);
