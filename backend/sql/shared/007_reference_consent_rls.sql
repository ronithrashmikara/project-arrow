GRANT SELECT ON public.districts TO arrow_local_rls_reader;
GRANT SELECT ON public.emission_factors TO arrow_local_rls_reader;
GRANT SELECT ON public.factor_versions TO arrow_local_rls_reader;
GRANT SELECT ON public.food_categories TO arrow_local_rls_reader;
GRANT SELECT ON public.sltda_categories TO arrow_local_rls_reader;
GRANT SELECT ON public.terms_versions TO arrow_local_rls_reader;
GRANT SELECT ON public.consents TO arrow_local_rls_reader;
-- Project Arrow R1: shared reference and consent RLS

-- No OCR/GHG business logic changes.

-- Existing table GRANTs are preserved.

ALTER TABLE public."districts" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_reference_read ON public."districts";

CREATE POLICY shared_reference_read
ON public."districts"
FOR SELECT
TO arrow_local_rls_reader
USING (EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.property_users pu ON pu.user_id = u.id
    WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
      AND u.is_active IS TRUE
      AND u.role = 'representative' AND pu.role = 'representative'
));

ALTER TABLE public."emission_factors" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_reference_read ON public."emission_factors";

CREATE POLICY shared_reference_read
ON public."emission_factors"
FOR SELECT
TO arrow_local_rls_reader
USING (EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.property_users pu ON pu.user_id = u.id
    WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
      AND u.is_active IS TRUE
      AND u.role = 'representative' AND pu.role = 'representative'
));

ALTER TABLE public."factor_versions" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_reference_read ON public."factor_versions";

CREATE POLICY shared_reference_read
ON public."factor_versions"
FOR SELECT
TO arrow_local_rls_reader
USING (EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.property_users pu ON pu.user_id = u.id
    WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
      AND u.is_active IS TRUE
      AND u.role = 'representative' AND pu.role = 'representative'
));

ALTER TABLE public."food_categories" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_reference_read ON public."food_categories";

CREATE POLICY shared_reference_read
ON public."food_categories"
FOR SELECT
TO arrow_local_rls_reader
USING (EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.property_users pu ON pu.user_id = u.id
    WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
      AND u.is_active IS TRUE
      AND u.role = 'representative' AND pu.role = 'representative'
));

ALTER TABLE public."sltda_categories" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_reference_read ON public."sltda_categories";

CREATE POLICY shared_reference_read
ON public."sltda_categories"
FOR SELECT
TO arrow_local_rls_reader
USING (EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.property_users pu ON pu.user_id = u.id
    WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
      AND u.is_active IS TRUE
      AND u.role = 'representative' AND pu.role = 'representative'
));

ALTER TABLE public."terms_versions" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_reference_read ON public."terms_versions";

CREATE POLICY shared_reference_read
ON public."terms_versions"
FOR SELECT
TO arrow_local_rls_reader
USING (EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.property_users pu ON pu.user_id = u.id
    WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
      AND u.is_active IS TRUE
      AND u.role = 'representative' AND pu.role = 'representative'
));

ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS own_consent_read ON public.consents;

CREATE POLICY own_consent_read
ON public.consents
FOR SELECT
TO arrow_local_rls_reader
USING (
    EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = consents.user_id
          AND u.auth_user_id::text =
              NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE
    )
);

