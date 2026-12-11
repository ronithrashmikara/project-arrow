-- DESIGN LAB ONLY. Entire file in a disposable local database.
-- Run as setup administrator, not as a runtime account. No production migration.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'arrow_security_test_phase1' THEN
    RAISE EXCEPTION 'Use only the disposable arrow_security_test_phase1 database';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'arrow_rls_lab')
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'arrow_rls_lab_runtime') THEN
    RAISE EXCEPTION 'Lab objects already exist; stop and inspect';
  END IF;
END $$;

CREATE SCHEMA arrow_rls_lab;
CREATE ROLE arrow_rls_lab_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
REVOKE ALL ON SCHEMA arrow_rls_lab FROM PUBLIC;
GRANT USAGE ON SCHEMA arrow_rls_lab TO arrow_rls_lab_runtime;

-- Representative example: verified Auth user UUID -> active membership.
CREATE TABLE arrow_rls_lab.membership (
  user_id uuid PRIMARY KEY,
  role_name text NOT NULL CHECK (role_name IN ('ADMIN','OWNER','REPRESENTATIVE','VERIFIER','POLICY_ANALYST','RESEARCHER')),
  hotel_id bigint,
  active boolean NOT NULL,
  CHECK ((role_name IN ('OWNER','REPRESENTATIVE')) = (hotel_id IS NOT NULL))
);
CREATE TABLE arrow_rls_lab.submission (
  id bigint PRIMARY KEY,
  hotel_id bigint NOT NULL,
  state text NOT NULL CHECK (state IN ('DRAFT','SUBMITTED','VERIFIED'))
);
CREATE TABLE arrow_rls_lab.assignment (
  submission_id bigint REFERENCES arrow_rls_lab.submission(id),
  verifier_user_id uuid REFERENCES arrow_rls_lab.membership(user_id),
  active boolean NOT NULL,
  PRIMARY KEY (submission_id, verifier_user_id)
);
-- Do NOT expose sensitive raw OCR columns in an owner summary table.
CREATE TABLE arrow_rls_lab.activity_summary (
  id bigint PRIMARY KEY,
  submission_id bigint NOT NULL REFERENCES arrow_rls_lab.submission(id),
  emissions_kg numeric NOT NULL CHECK (emissions_kg >= 0)
);
CREATE TABLE arrow_rls_lab.activity_draft (
  id bigint PRIMARY KEY,
  hotel_id bigint NOT NULL,
  actor_id uuid NOT NULL REFERENCES arrow_rls_lab.membership(user_id),
  quantity numeric NOT NULL CHECK (quantity >= 0),
  state text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT','SUBMITTED'))
);
CREATE TABLE arrow_rls_lab.released_aggregate (
  id bigint PRIMARY KEY,
  audience text NOT NULL CHECK (audience IN ('POLICY_ANALYST','RESEARCHER')),
  hotel_count integer NOT NULL CHECK (hotel_count >= 5),
  total_kg numeric NOT NULL
);

INSERT INTO arrow_rls_lab.membership VALUES
 ('00000000-0000-0000-0000-000000000001','OWNER',1,true),
 ('00000000-0000-0000-0000-000000000002','REPRESENTATIVE',1,true),
 ('00000000-0000-0000-0000-000000000003','VERIFIER',NULL,true),
 ('00000000-0000-0000-0000-000000000004','POLICY_ANALYST',NULL,true),
 ('00000000-0000-0000-0000-000000000005','RESEARCHER',NULL,true),
 ('00000000-0000-0000-0000-000000000006','ADMIN',NULL,true),
 ('00000000-0000-0000-0000-000000000007','OWNER',1,false),
 ('00000000-0000-0000-0000-000000000008','REPRESENTATIVE',2,true);
INSERT INTO arrow_rls_lab.submission VALUES (10,1,'VERIFIED'),(11,1,'SUBMITTED'),(20,2,'VERIFIED');
INSERT INTO arrow_rls_lab.assignment VALUES (11,'00000000-0000-0000-0000-000000000003',true);
INSERT INTO arrow_rls_lab.activity_summary VALUES (10,10,50),(11,11,25),(20,20,100);
INSERT INTO arrow_rls_lab.activity_draft VALUES
 (1,1,'00000000-0000-0000-0000-000000000002',100,'DRAFT'),
 (2,2,'00000000-0000-0000-0000-000000000008',200,'DRAFT'),
 (3,1,'00000000-0000-0000-0000-000000000002',75,'SUBMITTED');
INSERT INTO arrow_rls_lab.released_aggregate VALUES (1,'POLICY_ANALYST',5,250),(2,'RESEARCHER',5,200);

-- Identity is set by trusted server after token validation, transaction-local.
-- This setting must never be exposed via arbitrary SQL to browser clients.
CREATE FUNCTION arrow_rls_lab.uid() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$ SELECT NULLIF(current_setting('app.current_user_id', true),'')::uuid $$;
REVOKE ALL ON FUNCTION arrow_rls_lab.uid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION arrow_rls_lab.uid() TO arrow_rls_lab_runtime;

ALTER TABLE arrow_rls_lab.membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE arrow_rls_lab.submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE arrow_rls_lab.assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE arrow_rls_lab.activity_summary ENABLE ROW LEVEL SECURITY;
ALTER TABLE arrow_rls_lab.activity_draft ENABLE ROW LEVEL SECURITY;
ALTER TABLE arrow_rls_lab.released_aggregate ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON ALL TABLES IN SCHEMA arrow_rls_lab TO arrow_rls_lab_runtime;
-- Deliberately no UPDATE of actor/hotel/status, no DELETE, no writes to assignments.
GRANT INSERT (id,hotel_id,actor_id,quantity), UPDATE (quantity)
ON arrow_rls_lab.activity_draft TO arrow_rls_lab_runtime;

CREATE POLICY membership_self ON arrow_rls_lab.membership FOR SELECT TO arrow_rls_lab_runtime
USING (user_id = arrow_rls_lab.uid() AND active);
CREATE POLICY assigned_self ON arrow_rls_lab.assignment FOR SELECT TO arrow_rls_lab_runtime
USING (verifier_user_id = arrow_rls_lab.uid() AND active AND EXISTS (
  SELECT 1 FROM arrow_rls_lab.membership m WHERE m.role_name = 'VERIFIER'
));
CREATE POLICY submission_scope ON arrow_rls_lab.submission FOR SELECT TO arrow_rls_lab_runtime
USING (EXISTS (SELECT 1 FROM arrow_rls_lab.membership m WHERE
  (m.role_name='OWNER' AND m.hotel_id=submission.hotel_id AND submission.state='VERIFIED')
  OR (m.role_name='REPRESENTATIVE' AND m.hotel_id=submission.hotel_id)
  OR (m.role_name='VERIFIER' AND submission.state IN ('SUBMITTED','VERIFIED') AND EXISTS (
    SELECT 1 FROM arrow_rls_lab.assignment a WHERE a.submission_id=submission.id
  ))
));
CREATE POLICY summary_scope ON arrow_rls_lab.activity_summary FOR SELECT TO arrow_rls_lab_runtime
USING (EXISTS (SELECT 1 FROM arrow_rls_lab.submission s WHERE s.id=activity_summary.submission_id));
CREATE POLICY rep_draft_read ON arrow_rls_lab.activity_draft FOR SELECT TO arrow_rls_lab_runtime
USING (EXISTS (SELECT 1 FROM arrow_rls_lab.membership m WHERE m.role_name='REPRESENTATIVE' AND m.hotel_id=activity_draft.hotel_id));
CREATE POLICY rep_draft_insert ON arrow_rls_lab.activity_draft FOR INSERT TO arrow_rls_lab_runtime
WITH CHECK (state='DRAFT' AND actor_id=arrow_rls_lab.uid() AND EXISTS (
  SELECT 1 FROM arrow_rls_lab.membership m WHERE m.role_name='REPRESENTATIVE' AND m.hotel_id=activity_draft.hotel_id
));
CREATE POLICY rep_draft_update ON arrow_rls_lab.activity_draft FOR UPDATE TO arrow_rls_lab_runtime
USING (state='DRAFT' AND actor_id=arrow_rls_lab.uid() AND EXISTS (
  SELECT 1 FROM arrow_rls_lab.membership m WHERE m.role_name='REPRESENTATIVE' AND m.hotel_id=activity_draft.hotel_id
))
WITH CHECK (state='DRAFT' AND actor_id=arrow_rls_lab.uid() AND EXISTS (
  SELECT 1 FROM arrow_rls_lab.membership m WHERE m.role_name='REPRESENTATIVE' AND m.hotel_id=activity_draft.hotel_id
));
-- Lab uses pre-reviewed synthetic releases; k>=5 alone is NOT privacy proof.
CREATE POLICY aggregate_audience ON arrow_rls_lab.released_aggregate FOR SELECT TO arrow_rls_lab_runtime
USING (EXISTS (SELECT 1 FROM arrow_rls_lab.membership m WHERE m.role_name=released_aggregate.audience));

-- Assert results as non-owner runtime role. No direct testing on live data.
SET LOCAL ROLE arrow_rls_lab_runtime;
DO $$
DECLARE affected integer; who text;
BEGIN
  PERFORM set_config('app.current_user_id','',true);
  IF (SELECT count(*) FROM arrow_rls_lab.submission) <> 0 THEN RAISE EXCEPTION 'missing identity leaked records'; END IF;

  PERFORM set_config('app.current_user_id','00000000-0000-0000-0000-000000000001',true);
  IF (SELECT array_agg(id ORDER BY id) FROM arrow_rls_lab.activity_summary) IS DISTINCT FROM ARRAY[10]::bigint[]
     OR EXISTS (SELECT 1 FROM arrow_rls_lab.activity_draft) THEN RAISE EXCEPTION 'owner isolation failed'; END IF;

  PERFORM set_config('app.current_user_id','00000000-0000-0000-0000-000000000002',true);
  IF (SELECT array_agg(id ORDER BY id) FROM arrow_rls_lab.activity_draft) IS DISTINCT FROM ARRAY[1,3]::bigint[] THEN
    RAISE EXCEPTION 'representative read isolation failed';
  END IF;
  UPDATE arrow_rls_lab.activity_draft SET quantity=125 WHERE id=1;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'own draft update failed'; END IF;
  UPDATE arrow_rls_lab.activity_draft SET quantity=125 WHERE id IN (2,3);
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>0 THEN RAISE EXCEPTION 'cross-tenant or submitted update allowed'; END IF;
  INSERT INTO arrow_rls_lab.activity_draft(id,hotel_id,actor_id,quantity)
  VALUES (4,1,arrow_rls_lab.uid(),42);
  BEGIN
    INSERT INTO arrow_rls_lab.activity_draft(id,hotel_id,actor_id,quantity)
    VALUES (5,2,arrow_rls_lab.uid(),42);
    RAISE EXCEPTION 'cross-tenant insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE arrow_rls_lab.activity_draft SET state='SUBMITTED' WHERE id=1;
    RAISE EXCEPTION 'direct state change allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('app.current_user_id','00000000-0000-0000-0000-000000000003',true);
  IF (SELECT array_agg(id ORDER BY id) FROM arrow_rls_lab.submission) IS DISTINCT FROM ARRAY[11]::bigint[]
     OR EXISTS (SELECT 1 FROM arrow_rls_lab.activity_draft) THEN RAISE EXCEPTION 'verifier scope failed'; END IF;

  PERFORM set_config('app.current_user_id','00000000-0000-0000-0000-000000000004',true);
  IF (SELECT array_agg(id ORDER BY id) FROM arrow_rls_lab.released_aggregate) IS DISTINCT FROM ARRAY[1]::bigint[]
     OR EXISTS (SELECT 1 FROM arrow_rls_lab.activity_summary) THEN RAISE EXCEPTION 'policy scope failed'; END IF;

  PERFORM set_config('app.current_user_id','00000000-0000-0000-0000-000000000005',true);
  IF (SELECT array_agg(id ORDER BY id) FROM arrow_rls_lab.released_aggregate) IS DISTINCT FROM ARRAY[2]::bigint[]
     OR EXISTS (SELECT 1 FROM arrow_rls_lab.activity_summary) THEN RAISE EXCEPTION 'research scope failed'; END IF;

  FOREACH who IN ARRAY ARRAY['00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000099']
  LOOP
    PERFORM set_config('app.current_user_id',who,true);
    IF EXISTS (SELECT 1 FROM arrow_rls_lab.submission)
       OR EXISTS (SELECT 1 FROM arrow_rls_lab.activity_draft)
       OR EXISTS (SELECT 1 FROM arrow_rls_lab.released_aggregate) THEN RAISE EXCEPTION 'unexpected raw access: %',who; END IF;
  END LOOP;
  RAISE NOTICE 'All synthetic Phase 1 lab assertions passed';
END $$;
RESET ROLE;
ROLLBACK;
