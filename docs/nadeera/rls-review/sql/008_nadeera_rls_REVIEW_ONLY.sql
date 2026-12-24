-- Project Arrow / Nadeera RLS candidate migration (REVIEW ONLY)
-- Based on migrations 001-007; PostgreSQL 15 / Supabase.
-- ASSUMPTION (NOT CONFIRMED): public.users.id = auth.users.id = auth.uid().
-- IMPORTANT: run only on an isolated development DB after team approval.
-- Manual approval guard: in same SQL session run:
--   BEGIN;
--   SELECT set_config('arrow.auth_mapping_approved','direct_uuid',true);
--   \i db/migrations/008_nadeera_rls_REVIEW_ONLY.sql  -- psql ONLY
--   COMMIT;
-- In Supabase SQL editor, paste the file content after BEGIN and set_config,
-- then COMMIT as one query; do not expect psql \\i to work in the SQL editor.
-- A transaction + config scoped to that transaction prevents accidental execution.

DO $guard$
BEGIN
  IF current_setting('arrow.auth_mapping_approved', true) IS DISTINCT FROM 'direct_uuid' THEN
    RAISE EXCEPTION 'RLS migration blocked: agree direct auth UUID mapping first. Do not execute unreviewed SQL.';
  END IF;
END;
$guard$;

-- Supabase helper schema must not be included in exposed API schemas.
CREATE SCHEMA IF NOT EXISTS arrow_private;
REVOKE ALL ON SCHEMA arrow_private FROM PUBLIC;
GRANT USAGE ON SCHEMA arrow_private TO authenticated;

-- Privileged helper avoids recursive RLS on property_users.
-- Install as a trusted migration owner; restrict EXECUTE to authenticated.
CREATE OR REPLACE FUNCTION arrow_private.is_active_property_member(p_property_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM public.property_users pu
    JOIN public.users u ON u.id = pu.user_id
    WHERE pu.property_id = p_property_id
      AND u.id = (SELECT auth.uid())
      AND u.is_active IS TRUE
  );
$fn$;
REVOKE ALL ON FUNCTION arrow_private.is_active_property_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION arrow_private.is_active_property_member(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION arrow_private.is_active_property_member(uuid) TO authenticated;

-- Profiles: only own row. For user creation, use trusted backend and approved workflow.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nadeera_own_profile_read ON public.users;
CREATE POLICY nadeera_own_profile_read ON public.users
FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()));

-- Membership rows: read own memberships, not someone else's.
ALTER TABLE public.property_users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nadeera_own_memberships_read ON public.property_users;
CREATE POLICY nadeera_own_memberships_read ON public.property_users
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

-- Hotel properties: access only member property.
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nadeera_member_properties_read ON public.properties;
CREATE POLICY nadeera_member_properties_read ON public.properties
FOR SELECT TO authenticated
USING ((SELECT arrow_private.is_active_property_member(id)));

-- Baseline SELECT-only policies for canonical property-scoped tables.
-- Write policies intentionally NOT added; backend operations must enforce roles,
-- status and verified-revision state transitions before writes are allowed.
DO $create_policies$
DECLARE
  item text;
  scoped_tables text[] := ARRAY[
    'season_profiles','water_meters','monthly_submissions',
    'energy_entries','water_entries','waste_entries','food_purchases',
    'evidence','emission_results','anomaly_flags','verifications',
    'leaderboard_snapshots','badges','targets','scenarios','reports','ai_insights'
  ];
BEGIN
  FOREACH item IN ARRAY scoped_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item);
    EXECUTE format('DROP POLICY IF EXISTS nadeera_member_read ON public.%I', item);
    EXECUTE format(
      'CREATE POLICY nadeera_member_read ON public.%I FOR SELECT TO authenticated USING ((SELECT arrow_private.is_active_property_member(property_id)))',
      item
    );
  END LOOP;
END;
$create_policies$;

-- Legacy OCR rows may have NULL property_uuid, which must NOT become global access.
DO $legacy_policies$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['ocr_drafts','confirmed_utility_bills','manual_activity_entries'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item);
    EXECUTE format('DROP POLICY IF EXISTS nadeera_legacy_member_read ON public.%I', item);
    EXECUTE format(
      'CREATE POLICY nadeera_legacy_member_read ON public.%I FOR SELECT TO authenticated USING (property_uuid IS NOT NULL AND (SELECT arrow_private.is_active_property_member(property_uuid)))',
      item
    );
  END LOOP;
END;
$legacy_policies$;

-- Audit logs can hold sensitive before/after state. Do not expose raw events to
-- hotel users merely because they belong to the property. Use a vetted
-- server-side audit viewer / redacted API with explicit role checks.
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nadeera_audit_member_read ON public.audit_logs;
REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
-- Trusted audit writer and admin reader privileges require separate approval.

-- Factor library: prevent unapproved client writes. Published reference factors
-- may be read, including older published versions needed for historical results.
ALTER TABLE public.factor_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emission_factors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nadeera_published_factor_versions_read ON public.factor_versions;
CREATE POLICY nadeera_published_factor_versions_read ON public.factor_versions
FOR SELECT TO authenticated
USING (published_at IS NOT NULL);
DROP POLICY IF EXISTS nadeera_published_factors_read ON public.emission_factors;
CREATE POLICY nadeera_published_factors_read ON public.emission_factors
FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.factor_versions fv
  WHERE fv.id = emission_factors.version_id AND fv.published_at IS NOT NULL
));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.factor_versions, public.emission_factors FROM PUBLIC, anon, authenticated;

-- NOTE: user-scoped/analyst tables and Supabase Storage policies require
-- separate policies before exposing them. Do not deploy this as a complete
-- security migration. Add write policies only when authorization is specified.
