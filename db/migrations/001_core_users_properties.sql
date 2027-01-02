-- ============================================================================
-- Project Arrow · Migration 001: Core Users, Reference Tables & Properties
-- Target: PostgreSQL 15+ / Supabase
-- Idempotent: Safe to re-run without destroying existing objects.
-- Note: RLS policies are intentionally deferred to the security/admin migration.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. districts
-- Sri Lankan administrative districts and provinces.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS districts (
    id       INT PRIMARY KEY,
    name     VARCHAR(64) NOT NULL UNIQUE,
    province VARCHAR(64) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_districts_province ON districts (province);

-- ----------------------------------------------------------------------------
-- 2. sltda_categories
-- Sri Lanka Tourism Development Authority (SLTDA) accommodation classifications.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sltda_categories (
    id    INT PRIMARY KEY,
    name  VARCHAR(100) NOT NULL,
    grade VARCHAR(32),
    code  VARCHAR(32) NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_sltda_categories_grade ON sltda_categories (grade);

-- ----------------------------------------------------------------------------
-- 3. users
-- Platform user directory (hotel representatives, managers, auditors, admins).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name          VARCHAR(128) NOT NULL,
    email              VARCHAR(255) NOT NULL UNIQUE,
    phone              VARCHAR(32),
    preferred_language VARCHAR(8) NOT NULL DEFAULT 'en',
    role               VARCHAR(32) NOT NULL DEFAULT 'representative',
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_users_preferred_language CHECK (
        preferred_language IN ('en', 'si', 'ta')
    ),
    CONSTRAINT chk_users_role CHECK (
        role IN ('super_admin', 'admin', 'auditor', 'manager', 'representative', 'viewer')
    )
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
CREATE INDEX IF NOT EXISTS idx_users_is_active ON users (is_active);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. properties
-- Registered hospitality properties participating in Project Arrow Digital MRV.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS properties (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name         VARCHAR(160) NOT NULL,
    category_id  INT REFERENCES sltda_categories (id) ON DELETE RESTRICT,
    district_id  INT REFERENCES districts (id) ON DELETE RESTRICT,
    sltda_reg_no VARCHAR(64) UNIQUE,
    rooms        INT NOT NULL DEFAULT 0,
    beds         INT NOT NULL DEFAULT 0,
    size_band    VARCHAR(32),
    pseudonym    VARCHAR(64) NOT NULL UNIQUE,
    status       VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_properties_rooms CHECK (rooms >= 0),
    CONSTRAINT chk_properties_beds CHECK (beds >= 0),
    CONSTRAINT chk_properties_size_band CHECK (
        size_band IS NULL OR size_band IN ('micro', 'small', 'medium', 'large', 'resort')
    ),
    CONSTRAINT chk_properties_status CHECK (
        status IN ('onboarding', 'active', 'suspended', 'archived')
    )
);

CREATE INDEX IF NOT EXISTS idx_properties_category_id ON properties (category_id);
CREATE INDEX IF NOT EXISTS idx_properties_district_id ON properties (district_id);
CREATE INDEX IF NOT EXISTS idx_properties_status ON properties (status);
CREATE INDEX IF NOT EXISTS idx_properties_created_at ON properties (created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. property_users
-- Bridge table linking users to properties (primary lookup for property-scoped RLS).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS property_users (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    property_id UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    role        VARCHAR(32) NOT NULL DEFAULT 'representative',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_property_users_user_property UNIQUE (user_id, property_id),
    CONSTRAINT chk_property_users_role CHECK (
        role IN ('owner', 'manager', 'representative', 'auditor', 'viewer')
    )
);

CREATE INDEX IF NOT EXISTS idx_property_users_user_id ON property_users (user_id);
CREATE INDEX IF NOT EXISTS idx_property_users_property_id ON property_users (property_id);
CREATE INDEX IF NOT EXISTS idx_property_users_created_at ON property_users (created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. season_profiles
-- Operational seasonality profile per property (1:1 with properties).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS season_profiles (
    property_id        UUID PRIMARY KEY REFERENCES properties (id) ON DELETE CASCADE,
    peak_months        INT[] NOT NULL DEFAULT '{}'::INT[],
    employees_peak     INT NOT NULL DEFAULT 0,
    employees_off_peak INT NOT NULL DEFAULT 0,
    expected_guests    INT NOT NULL DEFAULT 0,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_season_profiles_peak_months CHECK (
        peak_months <@ ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    ),
    CONSTRAINT chk_season_profiles_employees_peak CHECK (employees_peak >= 0),
    CONSTRAINT chk_season_profiles_employees_off_peak CHECK (employees_off_peak >= 0),
    CONSTRAINT chk_season_profiles_expected_guests CHECK (expected_guests >= 0)
);
