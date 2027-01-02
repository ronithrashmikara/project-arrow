\set ON_ERROR_STOP on
-- Only the disposable CI database, never the application database.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'arrow_test_shared_pr8' THEN
        RAISE EXCEPTION 'Dedicated shared CI database required';
    END IF;
    IF (SELECT count(*) FROM public.users WHERE auth_user_id IS NULL) <> 6
       OR (SELECT count(*) FROM public.property_users) <> 4 THEN
        RAISE EXCEPTION 'Migration modified existing identities or memberships';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.property_users pu
        JOIN public.users u ON u.id=pu.user_id
        WHERE u.id='10000000-0000-4000-8000-000000000001'
          AND pu.property_id='20000000-0000-4000-8000-000000000001'
    ) THEN RAISE EXCEPTION 'Internal identity/FK not preserved'; END IF;
END $$;

UPDATE public.users SET auth_user_id = CASE id
    WHEN '10000000-0000-4000-8000-000000000001' THEN '90000000-0000-4000-8000-000000000001'::uuid
    WHEN '10000000-0000-4000-8000-000000000002' THEN '90000000-0000-4000-8000-000000000002'::uuid
    WHEN '10000000-0000-4000-8000-000000000003' THEN '90000000-0000-4000-8000-000000000003'::uuid
    WHEN '10000000-0000-4000-8000-000000000005' THEN '90000000-0000-4000-8000-000000000005'::uuid
END WHERE id IN ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000005');

DO $$ BEGIN
    BEGIN
        UPDATE public.users SET auth_user_id='90000000-0000-4000-8000-000000000001'
        WHERE id='10000000-0000-4000-8000-000000000004';
        RAISE EXCEPTION 'Duplicate mapped UUID was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    IF (SELECT count(*) FROM public.users WHERE auth_user_id IS NULL) <> 2 THEN
        RAISE EXCEPTION 'Unmapped identity preservation failed';
    END IF;
END $$;

INSERT INTO public.ocr_confirmation_provenance(id,bill_id,draft_id,property_id,submission_id,reviewer_user_id,confirmed_at,confirmation_method) VALUES
('60000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now(),'authorized_human_review'),
('60000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now(),'authorized_human_review');
COMMIT;

-- Test with a real restricted session identity and the same SET ROLE used by
-- shared_rls_cursor. Do not run assertions as postgres/table owner.
SET SESSION AUTHORIZATION arrow_shared_ci_login;
BEGIN;
SET LOCAL ROLE arrow_local_rls_reader;
DO $$
DECLARE
    subject text;
    expected uuid;
    expected_user uuid;
    t text;
    tenant text;
    seen uuid[];
    ref_count bigint;
BEGIN
    IF session_user <> 'arrow_shared_ci_login'
       OR current_user <> 'arrow_local_rls_reader'
       OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN (session_user,current_user)
                  AND (rolsuper OR rolbypassrls))
       OR NOT row_security_active('public.properties')
       OR NOT row_security_active('public.property_users')
       OR NOT row_security_active('public.users') THEN
        RAISE EXCEPTION 'Tests must use a restricted non-owner RLS role';
    END IF;
    IF has_table_privilege(current_user,'public.users','UPDATE')
       OR has_table_privilege(current_user,'public.property_users','INSERT')
       OR has_table_privilege(current_user,'public.monthly_submissions','INSERT')
       OR has_table_privilege(current_user,'public.audit_logs','SELECT') THEN
        RAISE EXCEPTION 'Reader has unauthorized write or sensitive-table permission';
    END IF;

    FOR subject, expected, expected_user IN
        SELECT * FROM (VALUES
            ('90000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'::uuid,'10000000-0000-4000-8000-000000000001'::uuid),
            ('90000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002'::uuid,'10000000-0000-4000-8000-000000000002'::uuid),
            ('90000000-0000-4000-8000-000000000003',NULL,NULL), -- inactive
            ('10000000-0000-4000-8000-000000000004',NULL,NULL), -- internal ID, unmapped
            ('90000000-0000-4000-8000-000000000005',NULL,'10000000-0000-4000-8000-000000000005'::uuid), -- no membership
            ('90000000-0000-4000-8000-999999999999',NULL,NULL), -- unknown
            ('',NULL,NULL) -- missing identity
        ) AS cases(auth_subject, property_id, internal_id)
    LOOP
        PERFORM set_config('app.current_user_id',subject,true);
        SELECT array_agg(id ORDER BY id) INTO seen FROM public.users;
        IF seen IS DISTINCT FROM (CASE WHEN expected_user IS NULL THEN NULL::uuid[] ELSE ARRAY[expected_user] END) THEN
            RAISE EXCEPTION 'Identity policy failed for subject %',subject;
        END IF;
        FOR t, tenant IN
            SELECT * FROM (VALUES
                ('properties','id'), ('property_users','property_id'),
                ('monthly_submissions','property_id'), ('energy_entries','property_id'),
                ('manual_activity_entries','property_uuid'), ('ocr_drafts','property_uuid'),
                ('confirmed_utility_bills','property_uuid'), ('ocr_confirmation_provenance','property_id')
            ) AS scoped(table_name,column_name)
        LOOP
            IF NOT row_security_active(('public.' || t)::regclass) THEN
                RAISE EXCEPTION 'RLS inactive for %',t;
            END IF;
            EXECUTE format('SELECT array_agg(%I ORDER BY %I) FROM public.%I',tenant,tenant,t) INTO seen;
            IF seen IS DISTINCT FROM (CASE WHEN expected IS NULL THEN NULL::uuid[] ELSE ARRAY[expected] END) THEN
                RAISE EXCEPTION 'Tenant policy failed on % for subject %: %',t,subject,seen;
            END IF;
        END LOOP;
        SELECT count(*) INTO ref_count FROM public.districts;
        IF (expected IS NULL AND ref_count <> 0) OR (expected IS NOT NULL AND ref_count = 0) THEN
            RAISE EXCEPTION 'Reference data access must require authorized membership';
        END IF;
        RAISE NOTICE 'PASS: restricted subject %, tenant %',subject,expected;
    END LOOP;
END $$;
ROLLBACK;
RESET SESSION AUTHORIZATION;
SELECT 'PASS: identity mapping, duplicate rejection, restricted RLS and UUID tenant isolation' AS result;
