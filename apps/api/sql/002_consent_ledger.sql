-- Draft: tables and roles to be confirmed with Sithum (schema) and Nadeera (RLS).

-- =========================================================
-- Project Arrow
-- Append-only consent ledger
-- =========================================================

-- ---------------------------------------------------------
-- 1. Consent records table
-- ---------------------------------------------------------

CREATE TABLE public.consent_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hotel_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    action TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    recorded_by TEXT NOT NULL,
    CONSTRAINT consent_records_purpose_check
        CHECK (purpose IN ('policy_dashboards', 'research_sharing')),
    CONSTRAINT consent_records_action_check
        CHECK (action IN ('granted', 'withdrawn'))
);

-- ---------------------------------------------------------
-- 2. Append-only guard
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_consent_record_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'consent_records is append-only; % is not allowed', TG_OP;
END;
$$;

CREATE TRIGGER consent_records_no_update_delete
BEFORE UPDATE OR DELETE ON public.consent_records
FOR EACH ROW
EXECUTE FUNCTION public.prevent_consent_record_mutation();

-- ---------------------------------------------------------
-- 3. Revoke mutation privileges
-- ---------------------------------------------------------

REVOKE UPDATE, DELETE, TRUNCATE ON public.consent_records
FROM app_admin, app_owner, app_verifier, app_researcher;
