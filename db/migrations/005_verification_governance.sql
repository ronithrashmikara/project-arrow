-- ============================================================================
-- Project Arrow · Migration 005: Verification, Governance, Notifications & Audit
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 001_core_users_properties.sql (users, properties),
--             002_monthly_data_evidence.sql (monthly_submissions)
-- Compatibility: Preserves every exact column, type, default, and index of
--                audit_logs from services/ocr-service/db/schema.sql, adding
--                nullable property_uuid for property-scoped RLS alignment.
-- Note: RLS policies are intentionally deferred to the security/admin migration.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. anomaly_flags
-- Automated or reviewer-raised data quality / plausibility anomalies.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS anomaly_flags (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id   UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    field_name    VARCHAR(64) NOT NULL,
    reason        TEXT NOT NULL,
    severity      VARCHAR(16) NOT NULL,
    resolution    VARCHAR(24) NOT NULL DEFAULT 'open',
    resolved_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    resolved_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_anomaly_flags_severity CHECK (
        severity IN ('low', 'medium', 'high', 'critical')
    ),
    CONSTRAINT chk_anomaly_flags_resolution CHECK (
        resolution IN ('open', 'confirmed_valid', 'corrected', 'dismissed')
    )
);

CREATE INDEX IF NOT EXISTS idx_anomaly_flags_submission_id ON anomaly_flags (submission_id);
CREATE INDEX IF NOT EXISTS idx_anomaly_flags_property_id ON anomaly_flags (property_id);
CREATE INDEX IF NOT EXISTS idx_anomaly_flags_severity ON anomaly_flags (severity);
CREATE INDEX IF NOT EXISTS idx_anomaly_flags_resolution ON anomaly_flags (resolution);
CREATE INDEX IF NOT EXISTS idx_anomaly_flags_resolved_by ON anomaly_flags (resolved_by);
CREATE INDEX IF NOT EXISTS idx_anomaly_flags_created_at ON anomaly_flags (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. verifications
-- Formal auditor/verifier sign-off decisions for monthly submissions.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS verifications (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL REFERENCES monthly_submissions (id) ON DELETE CASCADE,
    property_id   UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    verifier_id   UUID REFERENCES users (id) ON DELETE SET NULL,
    decision      VARCHAR(24) NOT NULL,
    comment       TEXT,
    evidence_hash VARCHAR(64),
    decided_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_verifications_decision CHECK (
        decision IN ('approved', 'returned', 'flagged')
    )
);

CREATE INDEX IF NOT EXISTS idx_verifications_submission_id ON verifications (submission_id);
CREATE INDEX IF NOT EXISTS idx_verifications_property_id ON verifications (property_id);
CREATE INDEX IF NOT EXISTS idx_verifications_verifier_id ON verifications (verifier_id);
CREATE INDEX IF NOT EXISTS idx_verifications_decision ON verifications (decision);
CREATE INDEX IF NOT EXISTS idx_verifications_decided_at ON verifications (decided_at DESC);

-- ----------------------------------------------------------------------------
-- 3. terms_versions
-- Versioned platform Terms of Use and Data Governance agreements.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS terms_versions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version_number INT NOT NULL UNIQUE,
    title          VARCHAR(160) NOT NULL,
    body           TEXT NOT NULL,
    effective_from DATE NOT NULL,
    published_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_terms_versions_number CHECK (version_number > 0)
);

CREATE INDEX IF NOT EXISTS idx_terms_versions_effective_from ON terms_versions (effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_terms_versions_published_by ON terms_versions (published_by);
CREATE INDEX IF NOT EXISTS idx_terms_versions_created_at ON terms_versions (created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. consents
-- User acceptance and research-sharing opt-in records per terms version.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS consents (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                  UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    terms_version_id         UUID NOT NULL REFERENCES terms_versions (id) ON DELETE RESTRICT,
    research_sharing_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    accepted_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    withdrawn_at             TIMESTAMPTZ,

    CONSTRAINT uq_consents_user_terms UNIQUE (user_id, terms_version_id),
    CONSTRAINT chk_consents_withdrawn_after_accepted CHECK (
        withdrawn_at IS NULL OR withdrawn_at >= accepted_at
    )
);

CREATE INDEX IF NOT EXISTS idx_consents_user_id ON consents (user_id);
CREATE INDEX IF NOT EXISTS idx_consents_terms_version_id ON consents (terms_version_id);
CREATE INDEX IF NOT EXISTS idx_consents_accepted_at ON consents (accepted_at DESC);

-- ----------------------------------------------------------------------------
-- 5. notifications
-- User notifications across email, SMS, push, and in-app channels.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    property_id UUID REFERENCES properties (id) ON DELETE CASCADE,
    channel     VARCHAR(16) NOT NULL,
    title       VARCHAR(160) NOT NULL,
    message     TEXT NOT NULL,
    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_notifications_channel CHECK (
        channel IN ('email', 'sms', 'push', 'in_app')
    )
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications (user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_property_id ON notifications (property_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications (is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_sent_at ON notifications (sent_at DESC);

-- ----------------------------------------------------------------------------
-- 6. import_jobs
-- Tracking for bulk spreadsheet imports (e.g., TTVC Resource Efficiency files).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import_jobs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id   UUID REFERENCES properties (id) ON DELETE SET NULL,
    user_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    file_name     VARCHAR(255) NOT NULL,
    file_hash     VARCHAR(64),
    rows_imported INT NOT NULL DEFAULT 0,
    status        VARCHAR(24) NOT NULL DEFAULT 'pending',
    error_summary JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at  TIMESTAMPTZ,

    CONSTRAINT chk_import_jobs_rows_imported CHECK (rows_imported >= 0),
    CONSTRAINT chk_import_jobs_status CHECK (
        status IN ('pending', 'processing', 'completed', 'failed')
    ),
    CONSTRAINT chk_import_jobs_completed_after_created CHECK (
        completed_at IS NULL OR completed_at >= created_at
    )
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_property_id ON import_jobs (property_id);
CREATE INDEX IF NOT EXISTS idx_import_jobs_user_id ON import_jobs (user_id);
CREATE INDEX IF NOT EXISTS idx_import_jobs_status ON import_jobs (status);
CREATE INDEX IF NOT EXISTS idx_import_jobs_created_at ON import_jobs (created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. audit_logs
-- APPEND-ONLY IMMUTABLE AUDIT TRAIL:
-- Application database roles MUST ONLY be granted INSERT and SELECT on this
-- table — NEVER grant UPDATE or DELETE in application roles or RLS policies.
-- Preserves every exact column, type, default, and index from
-- services/ocr-service/db/schema.sql.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type    VARCHAR(48) NOT NULL,              -- ocr_draft, confirmed_utility_bill, manual_activity_entry
    entity_id      VARCHAR(128) NOT NULL,
    action         VARCHAR(48) NOT NULL,              -- extracted, approved, amended, rejected, manual_submitted, excel_imported
    actor_id       VARCHAR(128) NOT NULL,
    evidence_hash  VARCHAR(64),
    previous_state JSONB,
    new_state      JSONB,
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);

ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS property_uuid UUID REFERENCES properties (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_property_uuid ON audit_logs (property_uuid);
