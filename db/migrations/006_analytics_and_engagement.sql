-- ============================================================================
-- Project Arrow · Migration 006: Analytics, Engagement & Reporting Views
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 001_core_users_properties.sql (districts, sltda_categories, users, properties),
--             002_monthly_data_evidence.sql (monthly_submissions),
--             004_factors_and_results.sql (emission_results)
-- Idempotent: Safe to re-run without destroying existing objects.
-- Note: RLS policies are intentionally deferred to the security/admin migration.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. leaderboard_snapshots
-- Periodic peer-benchmarking snapshots per property, category, and size band.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id        UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    period             DATE NOT NULL,
    category_id        INT NOT NULL REFERENCES sltda_categories (id) ON DELETE RESTRICT,
    size_band          VARCHAR(32) NOT NULL,
    kg_per_guest_night NUMERIC(16, 6) NOT NULL,
    rank_position      INT NOT NULL,
    band               VARCHAR(32) NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_leaderboard_snapshots_property_period UNIQUE (property_id, period),
    CONSTRAINT chk_leaderboard_snapshots_size_band CHECK (
        size_band IN ('micro', 'small', 'medium', 'large', 'resort')
    ),
    CONSTRAINT chk_leaderboard_snapshots_kg_per_gn CHECK (kg_per_guest_night >= 0),
    CONSTRAINT chk_leaderboard_snapshots_rank CHECK (rank_position > 0),
    CONSTRAINT chk_leaderboard_snapshots_band CHECK (
        band IN ('leader', 'good', 'average', 'needs_work')
    )
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_property_id ON leaderboard_snapshots (property_id);
CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_period ON leaderboard_snapshots (period DESC);
CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_category_id ON leaderboard_snapshots (category_id);
CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_band ON leaderboard_snapshots (band);
CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_created_at ON leaderboard_snapshots (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. badges
-- Verified sustainability achievement badges with public QR verification tokens.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS badges (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    badge_name  VARCHAR(128) NOT NULL,
    tier        VARCHAR(32) NOT NULL,
    year        INT NOT NULL,
    qr_token    VARCHAR(128) NOT NULL UNIQUE,
    issued_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    issued_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_badges_property_name_year UNIQUE (property_id, badge_name, year),
    CONSTRAINT chk_badges_tier CHECK (
        tier IN ('bronze', 'silver', 'gold', 'platinum', 'verified')
    ),
    CONSTRAINT chk_badges_year CHECK (year >= 2020)
);

CREATE INDEX IF NOT EXISTS idx_badges_property_id ON badges (property_id);
CREATE INDEX IF NOT EXISTS idx_badges_tier ON badges (tier);
CREATE INDEX IF NOT EXISTS idx_badges_year ON badges (year DESC);
CREATE INDEX IF NOT EXISTS idx_badges_issued_by ON badges (issued_by);
CREATE INDEX IF NOT EXISTS idx_badges_issued_at ON badges (issued_at DESC);

-- ----------------------------------------------------------------------------
-- 3. targets
-- Property-level GHG emissions reduction targets relative to a baseline year.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS targets (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id   UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    baseline_year INT NOT NULL,
    target_year   INT NOT NULL,
    reduction_pct NUMERIC(5, 2) NOT NULL,
    created_by    UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_targets_baseline_year CHECK (baseline_year >= 2020),
    CONSTRAINT chk_targets_target_year CHECK (target_year >= baseline_year),
    CONSTRAINT chk_targets_reduction_pct CHECK (
        reduction_pct >= 0.00 AND reduction_pct <= 100.00
    )
);

CREATE INDEX IF NOT EXISTS idx_targets_property_id ON targets (property_id);
CREATE INDEX IF NOT EXISTS idx_targets_created_by ON targets (created_by);
CREATE INDEX IF NOT EXISTS idx_targets_created_at ON targets (created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. scenarios
-- What-if decarbonization & cost-savings simulations (solar PV, LED, biogas).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS scenarios (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id             UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    name                    VARCHAR(160) NOT NULL,
    parameters              JSONB NOT NULL DEFAULT '{}'::jsonb,
    estimated_co2e_saved_kg NUMERIC(16, 4),
    estimated_lkr_saved     NUMERIC(16, 2),
    payback_years           NUMERIC(8, 2),
    created_by              UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_scenarios_co2e_saved CHECK (
        estimated_co2e_saved_kg IS NULL OR estimated_co2e_saved_kg >= 0
    ),
    CONSTRAINT chk_scenarios_lkr_saved CHECK (
        estimated_lkr_saved IS NULL OR estimated_lkr_saved >= 0
    ),
    CONSTRAINT chk_scenarios_payback_years CHECK (
        payback_years IS NULL OR payback_years >= 0
    )
);

CREATE INDEX IF NOT EXISTS idx_scenarios_property_id ON scenarios (property_id);
CREATE INDEX IF NOT EXISTS idx_scenarios_created_by ON scenarios (created_by);
CREATE INDEX IF NOT EXISTS idx_scenarios_created_at ON scenarios (created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. reports
-- Generated sustainability / carbon footprint PDF/CSV report artifacts.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reports (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id  UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    period_label VARCHAR(64) NOT NULL,
    file_url     TEXT,
    is_estimated BOOLEAN NOT NULL DEFAULT FALSE,
    created_by   UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_property_id ON reports (property_id);
CREATE INDEX IF NOT EXISTS idx_reports_period_label ON reports (period_label);
CREATE INDEX IF NOT EXISTS idx_reports_created_by ON reports (created_by);
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports (created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. ai_insights
-- AI-generated monthly efficiency summaries and prioritized recommendations.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_insights (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id     UUID NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
    submission_id   UUID REFERENCES monthly_submissions (id) ON DELETE SET NULL,
    summary         TEXT NOT NULL,
    recommendations JSONB NOT NULL DEFAULT '[]'::jsonb,
    model_name      VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_insights_property_id ON ai_insights (property_id);
CREATE INDEX IF NOT EXISTS idx_ai_insights_submission_id ON ai_insights (submission_id);
CREATE INDEX IF NOT EXISTS idx_ai_insights_created_at ON ai_insights (created_at DESC);

-- ============================================================================
-- Analytics Views
-- ============================================================================

-- ----------------------------------------------------------------------------
-- View 1: vw_monthly_property_summary
-- Combines monthly submissions, property metadata, and the latest calculated
-- emission_results row for each submission.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_monthly_property_summary WITH (security_invoker = true) AS
SELECT
    ms.property_id,
    p.pseudonym,
    d.name AS district_name,
    sc.name AS category_name,
    p.size_band,
    ms.period,
    ms.guest_nights,
    ms.status,
    ms.completeness_pct,
    er.scope1_kg,
    er.scope2_kg,
    er.scope3_kg,
    er.total_kg,
    er.kg_per_guest_night,
    er.is_estimated
FROM monthly_submissions AS ms
JOIN properties AS p
    ON p.id = ms.property_id
LEFT JOIN districts AS d
    ON d.id = p.district_id
LEFT JOIN sltda_categories AS sc
    ON sc.id = p.category_id
LEFT JOIN LATERAL (
    SELECT
        r.scope1_kg,
        r.scope2_kg,
        r.scope3_kg,
        r.total_kg,
        r.kg_per_guest_night,
        r.is_estimated
    FROM emission_results AS r
    WHERE r.submission_id = ms.id
      AND r.property_id = ms.property_id
    ORDER BY r.calculated_at DESC, r.id DESC
    LIMIT 1
) AS er ON TRUE;

-- ----------------------------------------------------------------------------
-- View 2: vw_district_category_emissions
-- Privacy-preserving regional/category benchmarks over verified submissions.
-- Enforces k-anonymity small-group suppression (HAVING >= 5 distinct properties).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_district_category_emissions WITH (security_invoker = true) AS
SELECT
    district_name,
    category_name,
    size_band,
    period,
    COUNT(DISTINCT property_id) AS property_count,
    -- A zero-night month can contribute emissions without contributing intensity.
    CASE WHEN COUNT(DISTINCT property_id) FILTER (WHERE kg_per_guest_night IS NOT NULL) >= 5
         THEN AVG(kg_per_guest_night) END AS avg_kg_per_guest_night,
    SUM(total_kg) AS total_emissions_kg
FROM vw_monthly_property_summary
WHERE status IN ('verified', 'locked')
  AND total_kg IS NOT NULL
GROUP BY
    district_name,
    category_name,
    size_band,
    period
HAVING COUNT(DISTINCT property_id) >= 5;
