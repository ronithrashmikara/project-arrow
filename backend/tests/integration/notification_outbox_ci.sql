-- Synthetic CI-only notification integration assertions. No SMTP, no external Auth.
-- Run after bootstrap and migration 060 in the separate ephemeral database.
BEGIN;
DO $$
BEGIN
    IF current_database() <> 'arrow_test_notifications' THEN
        RAISE EXCEPTION 'Notification test requires the isolated CI database';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_class
        WHERE oid = 'public.arrow_notification_outbox'::regclass AND relrowsecurity
    ) THEN RAISE EXCEPTION 'Notification table RLS not enabled'; END IF;
    IF pg_has_role('arrow_test_api', 'arrow_notification_worker', 'MEMBER') THEN
        RAISE EXCEPTION 'API role must not have worker privileges';
    END IF;
END $$;

-- Synthetic users only; no real addresses.
INSERT INTO public.user_roles(user_id,role)
VALUES ('10000000-0000-4000-8000-000000000001','ADMIN');

SET LOCAL ROLE arrow_test_api;
SELECT set_config('app.current_user_id','10000000-0000-4000-8000-000000000001',true);
INSERT INTO public.hotels(id,hotel_name,email)
VALUES (910001,'Notification CI test hotel','ci@example.test');
UPDATE public.hotels SET status='REJECTED' WHERE id=910001;
INSERT INTO public.user_roles(user_id,role,hotel_id)
VALUES ('10000000-0000-4000-8000-000000000002','OWNER',910001);
UPDATE public.user_roles SET is_active=false
WHERE user_id='10000000-0000-4000-8000-000000000002';

-- Same SQL as the MFA alert queue. Repeating exact event deduplicates.
INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,target_user,detail)
VALUES ('ci-login','LOGIN','USER','10000000-0000-4000-8000-000000000001','MFA')
ON CONFLICT DO NOTHING;
INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,target_user,detail)
VALUES ('ci-login','LOGIN','USER','10000000-0000-4000-8000-000000000001','MFA')
ON CONFLICT DO NOTHING;

DO $$
BEGIN
    BEGIN
        INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,target_user,detail)
        VALUES ('ci-other-login','LOGIN','USER','10000000-0000-4000-8000-000000000002','MFA');
        RAISE EXCEPTION 'API allowed login alert for another user';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM event_key FROM public.arrow_notification_outbox;
        RAISE EXCEPTION 'API was able to read outbox';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,detail)
        VALUES ('ci-fake-reminder','REMINDER','ADMIN','TODAY');
        RAISE EXCEPTION 'API was able to enqueue reminder';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;

-- An unassigned/disabled non-admin identity cannot enqueue a login.
SELECT set_config('app.current_user_id','10000000-0000-4000-8000-000000000002',true);
DO $$
BEGIN
    BEGIN
        INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,target_user,detail)
        VALUES ('ci-non-admin','LOGIN','USER','10000000-0000-4000-8000-000000000002','MFA');
        RAISE EXCEPTION 'Non-admin was able to queue a login alert';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;
RESET ROLE;
SELECT set_config('app.current_user_id','',true);

SET LOCAL ROLE arrow_notification_worker;
DO $$
BEGIN
    IF (SELECT count(*) FROM public.arrow_notification_outbox
        WHERE hotel_id=910001 AND event_type='HOTEL_REGISTERED') <> 2
    THEN RAISE EXCEPTION 'Expected two hotel registration events'; END IF;
    IF (SELECT count(*) FROM public.arrow_notification_outbox
        WHERE hotel_id=910001 AND event_type='HOTEL_STATUS') <> 2
    THEN RAISE EXCEPTION 'Expected two hotel status events'; END IF;
    IF (SELECT count(*) FROM public.arrow_notification_outbox
        WHERE target_user='10000000-0000-4000-8000-000000000002' AND event_type='ROLE_ASSIGNED') <> 1
    THEN RAISE EXCEPTION 'Role assignment event missing'; END IF;
    IF (SELECT count(*) FROM public.arrow_notification_outbox
        WHERE target_user='10000000-0000-4000-8000-000000000002' AND event_type='ROLE_UPDATED') <> 1
    THEN RAISE EXCEPTION 'Role updated event missing'; END IF;
    IF (SELECT count(*) FROM public.arrow_notification_outbox
        WHERE event_key='ci-login') <> 1
    THEN RAISE EXCEPTION 'Login event was not deduplicated'; END IF;
    IF (SELECT email FROM public.hotels WHERE id=910001) IS DISTINCT FROM 'ci@example.test'
    THEN RAISE EXCEPTION 'Worker cannot read documented contact'; END IF;
    BEGIN
        UPDATE public.hotels SET email='bad@example.test' WHERE id=910001;
        RAISE EXCEPTION 'Worker was able to change hotel contact';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM public.arrow_notification_outbox WHERE event_key='ci-login';
        RAISE EXCEPTION 'Worker was able to delete an event';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,target_user,detail)
        VALUES ('ci-fake-login','LOGIN','USER','10000000-0000-4000-8000-000000000001','MFA');
        RAISE EXCEPTION 'Worker was able to forge login alert';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;

INSERT INTO public.arrow_notification_outbox(event_key,event_type,recipient_kind,hotel_id,detail)
VALUES ('ci-reminder','REMINDER','ADMIN',910001,'TODAY') ON CONFLICT DO NOTHING;
UPDATE public.arrow_notification_outbox SET status='SENT',delivered_at=now() WHERE event_key='ci-reminder';
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.arrow_notification_outbox
                   WHERE event_key='ci-reminder' AND status='SENT' AND delivered_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Worker delivery state change failed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo NOTIFICATION MIGRATION AND AUTHORIZATION ASSERTIONS PASSED
