-- Apply ONLY to the local R1 Admin database after existing R1 security migrations.
-- psql -v ON_ERROR_STOP=1 -v api_role=your_restricted_api_login -f this_file
BEGIN;
SELECT set_config('arrow.notification_api_role', :'api_role', true);
DO $$
DECLARE api_name text := current_setting('arrow.notification_api_role');
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_name AND rolcanlogin
                   AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
       OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner
                  WHERE c.oid IN ('public.hotels'::regclass,'public.user_roles'::regclass)
                    AND pg_has_role(api_name,r.rolname,'MEMBER')) THEN
        RAISE EXCEPTION 'The API needs a restricted non-owner runtime database role';
    END IF;
END $$;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='arrow_notification_worker') THEN
        CREATE ROLE arrow_notification_worker NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='arrow_notification_worker'
       AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolcanlogin)) THEN
        RAISE EXCEPTION 'Existing notification worker role is incompatible';
    END IF;
END $$;
DO $$
BEGIN
    IF pg_has_role(current_setting('arrow.notification_api_role'),'arrow_notification_worker','MEMBER') THEN
        RAISE EXCEPTION 'API login must not inherit worker privileges';
    END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.arrow_notification_outbox (
    event_key text PRIMARY KEY CHECK (length(event_key) BETWEEN 1 AND 240),
    event_type text NOT NULL CHECK (event_type IN ('HOTEL_REGISTERED','HOTEL_STATUS','ROLE_ASSIGNED','ROLE_UPDATED','LOGIN','REMINDER')),
    recipient_kind text NOT NULL CHECK (recipient_kind IN ('ADMIN','HOTEL','USER')),
    target_user uuid,
    hotel_id bigint,
    detail text NOT NULL DEFAULT '' CHECK (length(detail)<=100),
    created_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED','SKIPPED')),
    attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
    next_attempt timestamptz NOT NULL DEFAULT now(),
    delivered_at timestamptz,
    CHECK ((recipient_kind='USER') = (target_user IS NOT NULL)),
    CHECK (recipient_kind<>'HOTEL' OR hotel_id IS NOT NULL)
);
ALTER TABLE public.arrow_notification_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.arrow_notification_outbox FROM PUBLIC;
-- Runtime API can ONLY enqueue its own verified login event. Database triggers enqueue other events.
GRANT INSERT(event_key,event_type,recipient_kind,target_user,detail) ON public.arrow_notification_outbox TO :"api_role";
DROP POLICY IF EXISTS own_login_notification ON public.arrow_notification_outbox;
CREATE POLICY own_login_notification ON public.arrow_notification_outbox FOR INSERT TO :"api_role"
WITH CHECK (event_type='LOGIN' AND recipient_kind='USER' AND target_user=public.current_app_user_id()
    AND public.is_admin() AND hotel_id IS NULL AND status='PENDING' AND attempts=0);
GRANT USAGE ON SCHEMA public TO arrow_notification_worker;
GRANT SELECT, INSERT, UPDATE(status,attempts,next_attempt,delivered_at) ON public.arrow_notification_outbox TO arrow_notification_worker;
DROP POLICY IF EXISTS worker_read ON public.arrow_notification_outbox;
CREATE POLICY worker_read ON public.arrow_notification_outbox FOR SELECT TO arrow_notification_worker USING (true);
DROP POLICY IF EXISTS worker_enqueue_reminders ON public.arrow_notification_outbox;
CREATE POLICY worker_enqueue_reminders ON public.arrow_notification_outbox FOR INSERT TO arrow_notification_worker
    WITH CHECK (event_type='REMINDER' AND status='PENDING' AND attempts=0);
DROP POLICY IF EXISTS worker_update_delivery ON public.arrow_notification_outbox;
CREATE POLICY worker_update_delivery ON public.arrow_notification_outbox FOR UPDATE TO arrow_notification_worker USING (true) WITH CHECK (true);
GRANT SELECT(id,email,status,registration_verification_status,registration_valid_to) ON public.hotels TO arrow_notification_worker;
DROP POLICY IF EXISTS arrow_worker_hotel_contacts ON public.hotels;
CREATE POLICY arrow_worker_hotel_contacts ON public.hotels FOR SELECT TO arrow_notification_worker USING (true);
GRANT SELECT(user_id,role,hotel_id,is_active) ON public.user_roles TO arrow_notification_worker;
DROP POLICY IF EXISTS arrow_worker_user_assignments ON public.user_roles;
CREATE POLICY arrow_worker_user_assignments ON public.user_roles FOR SELECT TO arrow_notification_worker USING (true);
-- Trigger functions are not executable by ordinary API clients.
CREATE OR REPLACE FUNCTION public.arrow_queue_hotel_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE key_prefix text; event_name text; event_detail text;
BEGIN
    IF TG_OP='INSERT' THEN
        key_prefix := 'hotel:'||NEW.id||':registered'; event_name := 'HOTEL_REGISTERED'; event_detail := 'PENDING';
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        key_prefix := 'hotel:'||NEW.id||':status:'||txid_current()||':'||NEW.status; event_name := 'HOTEL_STATUS'; event_detail := NEW.status;
    ELSE RETURN NEW;
    END IF;
    INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,hotel_id,detail)
    VALUES (key_prefix||':admin',event_name,'ADMIN',NEW.id,event_detail),
           (key_prefix||':hotel',event_name,'HOTEL',NEW.id,event_detail)
    ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.arrow_queue_hotel_notification() FROM PUBLIC;
DROP TRIGGER IF EXISTS arrow_hotel_notification ON public.hotels;
CREATE TRIGGER arrow_hotel_notification AFTER INSERT OR UPDATE OF status ON public.hotels
    FOR EACH ROW EXECUTE FUNCTION public.arrow_queue_hotel_notification();
CREATE OR REPLACE FUNCTION public.arrow_queue_role_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE event_name text;
BEGIN
    IF TG_OP='INSERT' THEN event_name := 'ROLE_ASSIGNED';
    ELSIF NEW.role IS DISTINCT FROM OLD.role OR NEW.hotel_id IS DISTINCT FROM OLD.hotel_id OR NEW.is_active IS DISTINCT FROM OLD.is_active
    THEN event_name := 'ROLE_UPDATED';
    ELSE RETURN NEW;
    END IF;
    INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,target_user,detail)
    VALUES ('role:'||NEW.id||':'||txid_current()||':'||NEW.role||':'||NEW.is_active,event_name,'USER',NEW.user_id,
            CASE WHEN NEW.is_active THEN 'ACTIVE' ELSE 'DISABLED' END)
    ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.arrow_queue_role_notification() FROM PUBLIC;
DROP TRIGGER IF EXISTS arrow_role_notification ON public.user_roles;
CREATE TRIGGER arrow_role_notification AFTER INSERT OR UPDATE ON public.user_roles
    FOR EACH ROW EXECUTE FUNCTION public.arrow_queue_role_notification();
COMMIT;
