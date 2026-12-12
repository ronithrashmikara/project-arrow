BEGIN;

ALTER TABLE public.hotels
    ADD COLUMN IF NOT EXISTS registration_verification_status varchar(20) NOT NULL DEFAULT 'UNVERIFIED'
        CHECK (registration_verification_status IN ('UNVERIFIED', 'VERIFIED', 'FAILED')),
    ADD COLUMN IF NOT EXISTS registration_verification_reference varchar(500),
    ADD COLUMN IF NOT EXISTS registration_checked_at timestamptz,
    ADD COLUMN IF NOT EXISTS registration_valid_to date;

CREATE OR REPLACE FUNCTION public.reject_audit_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are append-only' USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_no_change ON public.audit_logs;
CREATE TRIGGER audit_logs_no_change
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.reject_audit_change();

DROP TRIGGER IF EXISTS audit_logs_no_truncate ON public.audit_logs;
CREATE TRIGGER audit_logs_no_truncate
    BEFORE TRUNCATE ON public.audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION public.reject_audit_change();

CREATE OR REPLACE FUNCTION public.audit_admin_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor uuid := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
    event_action text;
    entity_name text;
    payload jsonb;
BEGIN
    IF TG_TABLE_NAME = 'hotels' THEN
        entity_name := 'HOTEL';
        IF TG_OP = 'INSERT' THEN
            event_action := 'HOTEL_REGISTERED';
        ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
            event_action := 'HOTEL_' || NEW.status;
        ELSIF NEW.registration_checked_at IS DISTINCT FROM OLD.registration_checked_at THEN
            event_action := 'HOTEL_REGISTRATION_' || NEW.registration_verification_status;
        ELSE
            event_action := 'HOTEL_UPDATED';
        END IF;
        payload := jsonb_build_object(
            'status', NEW.status,
            'registration_status', NEW.registration_verification_status,
            'valid_to', NEW.registration_valid_to,
            'verification_reference', NEW.registration_verification_reference
        );
    ELSIF TG_TABLE_NAME = 'emission_factors' THEN
        entity_name := 'EMISSION_FACTOR';
        IF TG_OP = 'INSERT' THEN
            event_action := 'FACTOR_CREATED';
        ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
            event_action := 'FACTOR_' || NEW.status;
        ELSE
            event_action := 'FACTOR_UPDATED';
        END IF;
        payload := jsonb_build_object('factor_code', NEW.factor_code, 'version', NEW.version,
            'status', NEW.status, 'factor_value', NEW.factor_value, 'factor_unit', NEW.factor_unit);
    ELSIF TG_TABLE_NAME = 'peer_groups' THEN
        entity_name := 'PEER_GROUP';
        IF TG_OP = 'INSERT' THEN
            event_action := 'PEER_GROUP_CREATED';
        ELSIF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
            event_action := CASE WHEN NEW.is_active THEN 'PEER_GROUP_RESTORED' ELSE 'PEER_GROUP_ARCHIVED' END;
        ELSE
            event_action := 'PEER_GROUP_UPDATED';
        END IF;
        payload := jsonb_build_object('is_active', NEW.is_active, 'district', NEW.district,
            'hotel_type', NEW.hotel_type, 'min_rooms', NEW.min_rooms, 'max_rooms', NEW.max_rooms);
    ELSE
        RAISE EXCEPTION 'Unexpected audit source table';
    END IF;

    INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (actor, event_action, entity_name, NEW.id::text, payload);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hotels_audit_change ON public.hotels;
CREATE TRIGGER hotels_audit_change
    AFTER INSERT OR UPDATE ON public.hotels
    FOR EACH ROW EXECUTE FUNCTION public.audit_admin_change();

DROP TRIGGER IF EXISTS factors_audit_change ON public.emission_factors;
CREATE TRIGGER factors_audit_change
    AFTER INSERT OR UPDATE ON public.emission_factors
    FOR EACH ROW EXECUTE FUNCTION public.audit_admin_change();

DROP TRIGGER IF EXISTS peer_groups_audit_change ON public.peer_groups;
CREATE TRIGGER peer_groups_audit_change
    AFTER INSERT OR UPDATE ON public.peer_groups
    FOR EACH ROW EXECUTE FUNCTION public.audit_admin_change();

COMMIT;
