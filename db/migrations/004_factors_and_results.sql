-- ============================================================================
-- Project Arrow · Migration 004: Emission Factor Versions & Calculation Results
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 001_core_users_properties.sql (users, properties),
--             002_monthly_data_evidence.sql (monthly_submissions)
-- Idempotent: Safe to re-run without destroying existing objects.
-- Note: RLS policies are intentionally deferred to the security/admin migration.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. factor_versions
-- Versioned emission factor registries (e.g., Sri Lanka Grid 2025/2026, DEFRA,
-- IPCC) so historical calculations remain reproducible and auditable.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS factor_versions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version_number INT NOT NULL UNIQUE,
    name           VARCHAR(128) NOT NULL,
    description    TEXT,
    published_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    published_at   TIMESTAMPTZ,
    is_active      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_factor_versions_number CHECK (version_number > 0)
);

CREATE INDEX IF NOT EXISTS idx_factor_versions_published_by ON factor_versions (published_by);
CREATE INDEX IF NOT EXISTS idx_factor_versions_is_active ON factor_versions (is_active);
CREATE INDEX IF NOT EXISTS idx_factor_versions_created_at ON factor_versions (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. emission_factors
-- Individual GHG conversion factors belonging to a factor_version.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS emission_factors (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version_id       UUID NOT NULL REFERENCES factor_versions (id) ON DELETE CASCADE,
    activity_type    VARCHAR(64) NOT NULL,
    scope            VARCHAR(16) NOT NULL,
    unit             VARCHAR(32) NOT NULL,
    kg_co2e_per_unit NUMERIC(16, 6) NOT NULL,
    source           VARCHAR(160),
    year             INT,
    region           VARCHAR(64) NOT NULL DEFAULT 'Sri Lanka',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_emission_factors_version_activity_unit UNIQUE (version_id, activity_type, unit),
    CONSTRAINT chk_emission_factors_scope CHECK (
        scope IN ('Scope 1', 'Scope 2', 'Scope 3', 'Avoided', 'Biogenic')
    ),
    CONSTRAINT chk_emission_factors_kg_co2e CHECK (kg_co2e_per_unit >= 0),
    CONSTRAINT chk_emission_factors_year CHECK (
        year IS NULL OR (year >= 1990 AND year <= 2100)
    )
);

CREATE INDEX IF NOT EXISTS idx_emission_factors_version_id ON emission_factors (version_id);
CREATE INDEX IF NOT EXISTS idx_emission_factors_scope ON emission_factors (scope);
CREATE INDEX IF NOT EXISTS idx_emission_factors_activity_type ON emission_factors (activity_type);
CREATE INDEX IF NOT EXISTS idx_emission_factors_created_at ON emission_factors (created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. emission_results
-- Calculated GHG totals per monthly submission and factor version.
-- Property-scoped via non-null property_id FK for straightforward RLS attachment.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS emission_results (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id      UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id        UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    factor_version_id  UUID NOT NULL REFERENCES factor_versions (id) ON DELETE RESTRICT,
    scope1_kg          NUMERIC(16, 4) NOT NULL DEFAULT 0.0000,
    scope2_kg          NUMERIC(16, 4) NOT NULL DEFAULT 0.0000,
    scope3_kg          NUMERIC(16, 4) NOT NULL DEFAULT 0.0000,
    avoided_kg         NUMERIC(16, 4) NOT NULL DEFAULT 0.0000,
    biogenic_kg        NUMERIC(16, 4) NOT NULL DEFAULT 0.0000,
    total_kg           NUMERIC(16, 4) NOT NULL DEFAULT 0.0000,
    kg_per_guest_night NUMERIC(16, 6),
    is_estimated       BOOLEAN NOT NULL DEFAULT FALSE,
    calculated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_emission_results_submission_version UNIQUE (submission_id, factor_version_id),
    CONSTRAINT chk_emission_results_scope1 CHECK (scope1_kg >= 0),
    CONSTRAINT chk_emission_results_scope2 CHECK (scope2_kg >= 0),
    CONSTRAINT chk_emission_results_scope3 CHECK (scope3_kg >= 0),
    CONSTRAINT chk_emission_results_avoided CHECK (avoided_kg >= 0),
    CONSTRAINT chk_emission_results_biogenic CHECK (biogenic_kg >= 0),
    CONSTRAINT chk_emission_results_total CHECK (total_kg >= 0),
    CONSTRAINT chk_emission_results_kg_per_gn CHECK (
        kg_per_guest_night IS NULL OR kg_per_guest_night >= 0
    )
);

CREATE INDEX IF NOT EXISTS idx_emission_results_submission_id ON emission_results (submission_id);
CREATE INDEX IF NOT EXISTS idx_emission_results_property_id ON emission_results (property_id);
CREATE INDEX IF NOT EXISTS idx_emission_results_factor_version_id ON emission_results (factor_version_id);
CREATE INDEX IF NOT EXISTS idx_emission_results_calculated_at ON emission_results (calculated_at DESC);
