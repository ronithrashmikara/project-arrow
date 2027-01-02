-- R1 shared schema prerequisite. Apply AFTER db/migrations/001-009
-- and BEFORE backend/sql/shared/005-008. Never apply to the legacy Admin DB.
BEGIN;

-- Provision the restricted NOLOGIN reader separately, not with a runtime password.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname = 'arrow_local_rls_reader'
          AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin
          AND NOT rolcreaterole AND NOT rolcreatedb
    ) THEN
        RAISE EXCEPTION 'Provision a restricted NOLOGIN arrow_local_rls_reader first';
    END IF;
END $$;

-- NULL means explicitly unmapped. Preserve the internal users.id primary key
-- and every property_users/user foreign key. No guessed backfill.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS auth_user_id uuid;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_attribute
        WHERE attrelid = 'public.users'::regclass
          AND attname = 'auth_user_id' AND atttypid = 'uuid'::regtype
          AND NOT attnotnull AND NOT attisdropped
    ) THEN
        RAISE EXCEPTION 'users.auth_user_id must be nullable UUID';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.users'::regclass
          AND conname = 'uq_users_auth_user_id'
    ) THEN
        ALTER TABLE public.users
            ADD CONSTRAINT uq_users_auth_user_id UNIQUE (auth_user_id);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid
        WHERE c.conrelid = 'public.users'::regclass
          AND c.conname = 'uq_users_auth_user_id'
          AND c.contype = 'u' AND c.convalidated
          AND a.attname = 'auth_user_id' AND c.conkey = ARRAY[a.attnum]
    ) THEN
        RAISE EXCEPTION 'Expected unique auth_user_id constraint missing or incompatible';
    END IF;
END $$;
COMMENT ON COLUMN public.users.auth_user_id IS
    'Verified Supabase Auth subject UUID; NULL = unmapped. Not the application primary key.';

GRANT USAGE ON SCHEMA public TO arrow_local_rls_reader;
-- Install the prerequisite policies missing from a fresh shared schema.
-- users_self_read is repeated idempotently in 008 for existing deployments.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.users FROM PUBLIC, arrow_local_rls_reader;
GRANT SELECT ON public.users TO arrow_local_rls_reader;
DROP POLICY IF EXISTS users_self_read ON public.users;
CREATE POLICY users_self_read ON public.users FOR SELECT TO arrow_local_rls_reader
USING (
    auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    AND is_active IS TRUE
);

ALTER TABLE public.property_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.property_users FROM PUBLIC, arrow_local_rls_reader;
GRANT SELECT ON public.property_users TO arrow_local_rls_reader;
DROP POLICY IF EXISTS r1_own_representative_membership ON public.property_users;
CREATE POLICY r1_own_representative_membership ON public.property_users
FOR SELECT TO arrow_local_rls_reader
USING (
    role = 'representative'
    AND EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = property_users.user_id
          AND u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
          AND u.is_active IS TRUE AND u.role = 'representative'
    )
);

-- All links below are canonical UUIDs, never the legacy OCR string property_id.
-- No write permissions or new role translation are granted.
DO $$
DECLARE t text; tenant text;
BEGIN
    FOR t, tenant IN
        SELECT * FROM (VALUES
            ('properties', 'id'),
            ('monthly_submissions', 'property_id'),
            ('ocr_drafts', 'property_uuid'),
            ('confirmed_utility_bills', 'property_uuid')
        ) AS scoped(table_name, tenant_column)
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, arrow_local_rls_reader', t);
        EXECUTE format('GRANT SELECT ON public.%I TO arrow_local_rls_reader', t);
        EXECUTE format('DROP POLICY IF EXISTS property_representative_read ON public.%I', t);
        EXECUTE format($policy$
            CREATE POLICY property_representative_read
            ON public.%I FOR SELECT TO arrow_local_rls_reader
            USING (EXISTS (
                SELECT 1 FROM public.users u
                JOIN public.property_users pu ON pu.user_id = u.id
                WHERE u.auth_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
                  AND u.is_active IS TRUE
                  AND u.role = 'representative' AND pu.role = 'representative'
                  AND pu.property_id = %I.%I
            ))
        $policy$, t, t, tenant);
    END LOOP;
END $$;

COMMIT;
