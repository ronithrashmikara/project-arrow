-- Project Arrow R1: property-scoped RLS
-- Representative read-only access.
-- Sensitive tables deny representative access.
ALTER TABLE public."ai_insights" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ai_insights" FROM PUBLIC;
REVOKE ALL ON public."ai_insights" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."ai_insights";
ALTER TABLE public."anomaly_flags" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."anomaly_flags" FROM PUBLIC;
REVOKE ALL ON public."anomaly_flags" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."anomaly_flags";
ALTER TABLE public."audit_logs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."audit_logs" FROM PUBLIC;
REVOKE ALL ON public."audit_logs" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."audit_logs";
ALTER TABLE public."badges" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."badges" FROM PUBLIC;
REVOKE ALL ON public."badges" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."badges";
GRANT SELECT ON public."badges" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."badges"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "badges"."property_id"::text
    )
);

ALTER TABLE public."emission_results" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."emission_results" FROM PUBLIC;
REVOKE ALL ON public."emission_results" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."emission_results";
GRANT SELECT ON public."emission_results" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."emission_results"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "emission_results"."property_id"::text
    )
);

ALTER TABLE public."energy_entries" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."energy_entries" FROM PUBLIC;
REVOKE ALL ON public."energy_entries" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."energy_entries";
GRANT SELECT ON public."energy_entries" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."energy_entries"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "energy_entries"."property_id"::text
    )
);

ALTER TABLE public."evidence" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."evidence" FROM PUBLIC;
REVOKE ALL ON public."evidence" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."evidence";
GRANT SELECT ON public."evidence" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."evidence"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "evidence"."property_id"::text
    )
);

ALTER TABLE public."food_purchases" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."food_purchases" FROM PUBLIC;
REVOKE ALL ON public."food_purchases" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."food_purchases";
GRANT SELECT ON public."food_purchases" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."food_purchases"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "food_purchases"."property_id"::text
    )
);

ALTER TABLE public."import_jobs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."import_jobs" FROM PUBLIC;
REVOKE ALL ON public."import_jobs" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."import_jobs";
GRANT SELECT ON public."import_jobs" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."import_jobs"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "import_jobs"."property_id"::text
    )
);

ALTER TABLE public."leaderboard_snapshots" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."leaderboard_snapshots" FROM PUBLIC;
REVOKE ALL ON public."leaderboard_snapshots" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."leaderboard_snapshots";
GRANT SELECT ON public."leaderboard_snapshots" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."leaderboard_snapshots"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "leaderboard_snapshots"."property_id"::text
    )
);

ALTER TABLE public."manual_activity_entries" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."manual_activity_entries" FROM PUBLIC;
REVOKE ALL ON public."manual_activity_entries" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."manual_activity_entries";
GRANT SELECT ON public."manual_activity_entries" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."manual_activity_entries"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "manual_activity_entries"."property_uuid"::text
    )
);

ALTER TABLE public."notifications" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."notifications" FROM PUBLIC;
REVOKE ALL ON public."notifications" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."notifications";
GRANT SELECT ON public."notifications" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."notifications"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "notifications"."property_id"::text
    )
);

ALTER TABLE public."reports" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."reports" FROM PUBLIC;
REVOKE ALL ON public."reports" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."reports";
GRANT SELECT ON public."reports" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."reports"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "reports"."property_id"::text
    )
);

ALTER TABLE public."scenarios" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."scenarios" FROM PUBLIC;
REVOKE ALL ON public."scenarios" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."scenarios";
GRANT SELECT ON public."scenarios" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."scenarios"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "scenarios"."property_id"::text
    )
);

ALTER TABLE public."season_profiles" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."season_profiles" FROM PUBLIC;
REVOKE ALL ON public."season_profiles" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."season_profiles";
GRANT SELECT ON public."season_profiles" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."season_profiles"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "season_profiles"."property_id"::text
    )
);

ALTER TABLE public."targets" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."targets" FROM PUBLIC;
REVOKE ALL ON public."targets" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."targets";
GRANT SELECT ON public."targets" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."targets"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "targets"."property_id"::text
    )
);

ALTER TABLE public."verifications" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."verifications" FROM PUBLIC;
REVOKE ALL ON public."verifications" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."verifications";
ALTER TABLE public."waste_entries" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."waste_entries" FROM PUBLIC;
REVOKE ALL ON public."waste_entries" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."waste_entries";
GRANT SELECT ON public."waste_entries" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."waste_entries"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "waste_entries"."property_id"::text
    )
);

ALTER TABLE public."water_entries" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."water_entries" FROM PUBLIC;
REVOKE ALL ON public."water_entries" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."water_entries";
GRANT SELECT ON public."water_entries" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."water_entries"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "water_entries"."property_id"::text
    )
);

ALTER TABLE public."water_meters" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."water_meters" FROM PUBLIC;
REVOKE ALL ON public."water_meters" FROM arrow_local_rls_reader;
DROP POLICY IF EXISTS property_representative_read ON public."water_meters";
GRANT SELECT ON public."water_meters" TO arrow_local_rls_reader;

CREATE POLICY property_representative_read
ON public."water_meters"
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.property_users pu ON pu.user_id = u.id
        WHERE u.auth_user_id::text =
          NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
          AND u.role = 'representative'
          AND pu.role = 'representative'
          AND pu.property_id::text = "water_meters"."property_id"::text
    )
);
