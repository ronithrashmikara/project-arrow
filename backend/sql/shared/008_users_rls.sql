ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.users TO arrow_local_rls_reader;

DROP POLICY IF EXISTS users_self_read ON public.users;

CREATE POLICY users_self_read
ON public.users
FOR SELECT
TO arrow_local_rls_reader
USING (
    auth_user_id::text =
        NULLIF(current_setting('app.current_user_id', true), '')
    AND is_active IS TRUE
);
