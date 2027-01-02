-- ============================================================================
-- Project Arrow · Migration 003: OCR & Activity Capture (Backward-Compatible)
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 001_core_users_properties.sql (properties),
--             002_monthly_data_evidence.sql (monthly_submissions)
-- Compatibility: Preserves every exact column, type, default, constraint, and
--                index from services/ocr-service/db/schema.sql (Option 1),
--                then adds nullable relational bridge columns (property_uuid,
--                submission_id) for RLS and monthly submission linkage.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ocr_drafts
-- Stores every OCR extraction in PENDING_REVIEW until a human confirms/rejects.
-- Policy: No unconfirmed OCR value enters confirmed_utility_bills.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ocr_drafts (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id                 VARCHAR(64) NOT NULL UNIQUE, -- SHA-256 evidence fingerprint
    property_id                 VARCHAR(64),                 -- Legacy string hotel / site identifier
    document_type               VARCHAR(32) NOT NULL,        -- electricity_bill, water_bill, lpg_receipt, generator_fuel, meter_reading
    status                      VARCHAR(32) NOT NULL DEFAULT 'pending_review',
    overall_confidence          NUMERIC(5, 4) NOT NULL DEFAULT 0.0000,
    requires_human_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
    fields                      JSONB NOT NULL DEFAULT '{}'::jsonb,
    low_confidence_fields       JSONB NOT NULL DEFAULT '[]'::jsonb,
    quality_assessment          JSONB,
    raw_full_text               TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_ocr_drafts_status CHECK (
        status IN ('pending', 'draft', 'pending_review', 'flagged_for_review', 'confirmed', 'rejected', 'failed')
    )
);

CREATE INDEX IF NOT EXISTS idx_ocr_drafts_status ON ocr_drafts (status);
CREATE INDEX IF NOT EXISTS idx_ocr_drafts_document_type ON ocr_drafts (document_type);
CREATE INDEX IF NOT EXISTS idx_ocr_drafts_created_at ON ocr_drafts (created_at DESC);

ALTER TABLE ocr_drafts
    ADD COLUMN IF NOT EXISTS property_uuid UUID REFERENCES properties (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS submission_id UUID REFERENCES monthly_submissions (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ocr_drafts_property_uuid ON ocr_drafts (property_uuid);
CREATE INDEX IF NOT EXISTS idx_ocr_drafts_submission_id ON ocr_drafts (submission_id);

-- ----------------------------------------------------------------------------
-- 2. confirmed_utility_bills
-- Immutable ledger of human-verified utility bills ready for GHG calculation
-- and Polygon Amoy anchoring.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS confirmed_utility_bills (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    draft_id              UUID REFERENCES ocr_drafts (id) ON DELETE RESTRICT,
    document_id           VARCHAR(64) NOT NULL UNIQUE, -- SHA-256 evidence hash
    property_id           VARCHAR(64),
    document_type         VARCHAR(32) NOT NULL,
    account_number        VARCHAR(64),
    billing_period        VARCHAR(64),
    units_kwh             NUMERIC(14, 4),
    units_m3              NUMERIC(14, 4),
    quantity_kg_or_liters NUMERIC(14, 4),
    fuel_type             VARCHAR(32),
    total_amount_lkr      NUMERIC(14, 2),
    verified_fields       JSONB NOT NULL DEFAULT '{}'::jsonb,
    was_amended           BOOLEAN NOT NULL DEFAULT FALSE,
    confirmed_by          VARCHAR(128) NOT NULL,
    confirmed_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ledger_anchor_tx      VARCHAR(128),                -- Optional blockchain tx hash
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_confirmed_bills_units_kwh CHECK (units_kwh IS NULL OR units_kwh >= 0),
    CONSTRAINT chk_confirmed_bills_units_m3 CHECK (units_m3 IS NULL OR units_m3 >= 0),
    CONSTRAINT chk_confirmed_bills_quantity CHECK (quantity_kg_or_liters IS NULL OR quantity_kg_or_liters >= 0)
);

CREATE INDEX IF NOT EXISTS idx_confirmed_bills_type ON confirmed_utility_bills (document_type);
CREATE INDEX IF NOT EXISTS idx_confirmed_bills_period ON confirmed_utility_bills (billing_period);
CREATE INDEX IF NOT EXISTS idx_confirmed_bills_confirmed_at ON confirmed_utility_bills (confirmed_at DESC);
CREATE INDEX IF NOT EXISTS idx_confirmed_bills_draft_id ON confirmed_utility_bills (draft_id);
CREATE INDEX IF NOT EXISTS idx_confirmed_bills_created_at ON confirmed_utility_bills (created_at DESC);

ALTER TABLE confirmed_utility_bills
    ADD COLUMN IF NOT EXISTS property_uuid UUID REFERENCES properties (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS submission_id UUID REFERENCES monthly_submissions (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_confirmed_bills_property_uuid ON confirmed_utility_bills (property_uuid);
CREATE INDEX IF NOT EXISTS idx_confirmed_bills_submission_id ON confirmed_utility_bills (submission_id);

-- ----------------------------------------------------------------------------
-- 3. manual_activity_entries
-- Stores manual sub-meter readings, LPG cylinder refills, Scope 3 activities,
-- and legacy TTVC Excel workbook imports.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS manual_activity_entries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evidence_hash   VARCHAR(64) NOT NULL,            -- SHA-256 of payload / imported file
    property_id     VARCHAR(64),
    entry_source    VARCHAR(32) NOT NULL DEFAULT 'manual', -- manual | excel_import
    category        VARCHAR(64) NOT NULL,            -- sub_meter_electricity, sub_meter_water, lpg_refill, waste_haulage, outsourced_laundry, guest_transport
    scope           VARCHAR(16) NOT NULL,            -- Scope 1 | Scope 2 | Scope 3
    quantity        NUMERIC(14, 4) NOT NULL,
    unit            VARCHAR(32) NOT NULL,            -- kWh, m3, kg, km, cylinders
    activity_date   DATE NOT NULL,
    reference_label VARCHAR(128),                    -- e.g. cylinder size, meter name, workbook filename
    notes           TEXT,
    submitted_by    VARCHAR(128) NOT NULL,
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status     VARCHAR(24) NOT NULL DEFAULT 'synced',

    CONSTRAINT chk_manual_source CHECK (entry_source IN ('manual', 'excel_import')),
    CONSTRAINT chk_manual_scope CHECK (scope IN ('Scope 1', 'Scope 2', 'Scope 3')),
    CONSTRAINT chk_manual_quantity CHECK (quantity >= 0)
);

CREATE INDEX IF NOT EXISTS idx_manual_entries_category ON manual_activity_entries (category);
CREATE INDEX IF NOT EXISTS idx_manual_entries_date ON manual_activity_entries (activity_date DESC);
CREATE INDEX IF NOT EXISTS idx_manual_entries_submitted_at ON manual_activity_entries (submitted_at DESC);

ALTER TABLE manual_activity_entries
    ADD COLUMN IF NOT EXISTS property_uuid UUID REFERENCES properties (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS submission_id UUID REFERENCES monthly_submissions (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_manual_entries_property_uuid ON manual_activity_entries (property_uuid);
CREATE INDEX IF NOT EXISTS idx_manual_entries_submission_id ON manual_activity_entries (submission_id);
