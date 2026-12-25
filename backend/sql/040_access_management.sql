BEGIN;

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
    SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = public.current_app_user_id() AND role = 'ADMIN' AND is_active
    );
$$;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emission_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.peer_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Arrow users see own role" ON public.user_roles;
CREATE POLICY "Arrow users see own role" ON public.user_roles FOR SELECT
USING (user_id = public.current_app_user_id() OR public.is_admin());

DROP POLICY IF EXISTS "Arrow admins manage roles" ON public.user_roles;
CREATE POLICY "Arrow admins manage roles" ON public.user_roles FOR INSERT
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins update roles" ON public.user_roles;
CREATE POLICY "Arrow admins update roles" ON public.user_roles FOR UPDATE
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins see hotels" ON public.hotels;
CREATE POLICY "Arrow admins see hotels" ON public.hotels FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins register hotels" ON public.hotels;
CREATE POLICY "Arrow admins register hotels" ON public.hotels FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins update hotels" ON public.hotels;
CREATE POLICY "Arrow admins update hotels" ON public.hotels FOR UPDATE
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins see factors" ON public.emission_factors;
CREATE POLICY "Arrow admins see factors" ON public.emission_factors FOR SELECT
USING (public.is_admin() OR (public.current_app_user_id() IS NOT NULL AND status = 'APPROVED'));

DROP POLICY IF EXISTS "Arrow admins create factors" ON public.emission_factors;
CREATE POLICY "Arrow admins create factors" ON public.emission_factors FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins update factors" ON public.emission_factors;
CREATE POLICY "Arrow admins update factors" ON public.emission_factors FOR UPDATE
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins manage peer groups" ON public.peer_groups;
DROP POLICY IF EXISTS "Arrow admins see peer groups" ON public.peer_groups;
CREATE POLICY "Arrow admins see peer groups" ON public.peer_groups FOR SELECT USING (public.is_admin());
DROP POLICY IF EXISTS "Arrow admins create peer groups" ON public.peer_groups;
CREATE POLICY "Arrow admins create peer groups" ON public.peer_groups FOR INSERT WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "Arrow admins update peer groups" ON public.peer_groups;
CREATE POLICY "Arrow admins update peer groups" ON public.peer_groups FOR UPDATE
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Arrow admins view audit" ON public.audit_logs;
CREATE POLICY "Arrow admins view audit" ON public.audit_logs FOR SELECT USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.audit_user_role_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor uuid := public.current_app_user_id();
    event_action text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        event_action := 'USER_ROLE_ASSIGNED';
    ELSIF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
        event_action := CASE WHEN NEW.is_active THEN 'USER_ACCESS_ENABLED' ELSE 'USER_ACCESS_DISABLED' END;
    ELSE
        event_action := 'USER_ROLE_UPDATED';
    END IF;

    INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (actor, event_action, 'USER_ROLE', NEW.id::text,
        jsonb_build_object('target_user_id', NEW.user_id, 'role', NEW.role,
            'hotel_id', NEW.hotel_id, 'is_active', NEW.is_active));
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_roles_audit_change ON public.user_roles;
CREATE TRIGGER user_roles_audit_change
    AFTER INSERT OR UPDATE ON public.user_roles
    FOR EACH ROW EXECUTE FUNCTION public.audit_user_role_change();

COMMIT;
