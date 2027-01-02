-- Synthetic rows in the fresh disposable shared CI DB only.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'arrow_test_shared_pr8' THEN
        RAISE EXCEPTION 'Dedicated shared CI database required';
    END IF;
    IF EXISTS (SELECT 1 FROM public.users) THEN
        RAISE EXCEPTION 'Expected fresh unseeded users table';
    END IF;
END $$;

CREATE ROLE arrow_local_rls_reader NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE arrow_shared_ci_login LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
    NOCREATEDB NOCREATEROLE PASSWORD 'arrow-shared-ci-only';
GRANT arrow_local_rls_reader TO arrow_shared_ci_login;
GRANT CONNECT ON DATABASE arrow_test_shared_pr8 TO arrow_shared_ci_login;

INSERT INTO public.users(id,full_name,email,role,is_active) VALUES
('10000000-0000-4000-8000-000000000001','Rep A','rep-a@example.test','representative',true),
('10000000-0000-4000-8000-000000000002','Rep B','rep-b@example.test','representative',true),
('10000000-0000-4000-8000-000000000003','Inactive','inactive@example.test','representative',false),
('10000000-0000-4000-8000-000000000004','Unmapped','unmapped@example.test','representative',true),
('10000000-0000-4000-8000-000000000005','No membership','no-member@example.test','representative',true),
('10000000-0000-4000-8000-000000000006','Second unmapped','unmapped2@example.test','representative',true);
INSERT INTO public.properties(id,name,pseudonym) VALUES
('20000000-0000-4000-8000-000000000001','Property A','ci-a'),
('20000000-0000-4000-8000-000000000002','Property B','ci-b');
INSERT INTO public.property_users(user_id,property_id,role) VALUES
('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','representative'),
('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','representative'),
('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','representative'),
('10000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000001','representative');
INSERT INTO public.monthly_submissions(id,property_id,period,submitted_by) VALUES
('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','2026-11-01','10000000-0000-4000-8000-000000000001'),
('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','2026-11-01','10000000-0000-4000-8000-000000000002');
INSERT INTO public.energy_entries(submission_id,property_id,fuel_type,quantity,unit) VALUES
('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','grid_electricity',100,'kWh'),
('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','grid_electricity',200,'kWh');

-- Deliberately conflicting historical string identifiers; canonical UUID wins.
INSERT INTO public.manual_activity_entries(evidence_hash,property_id,property_uuid,submission_id,category,scope,quantity,unit,activity_date,submitted_by) VALUES
(repeat('a',64),'20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','sub_meter_electricity','Scope 2',100,'kWh','2026-11-01','synthetic'),
(repeat('b',64),'20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','sub_meter_electricity','Scope 2',200,'kWh','2026-11-01','synthetic'),
(repeat('c',64),'20000000-0000-4000-8000-000000000001',NULL,NULL,'sub_meter_electricity','Scope 2',300,'kWh','2026-11-01','synthetic');

INSERT INTO public.ocr_drafts(id,document_id,property_id,property_uuid,submission_id,document_type) VALUES
('40000000-0000-4000-8000-000000000001',repeat('a',64),'legacy-b','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','electricity_bill'),
('40000000-0000-4000-8000-000000000002',repeat('b',64),'legacy-a','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','electricity_bill');
INSERT INTO public.confirmed_utility_bills(id,draft_id,document_id,property_id,property_uuid,submission_id,document_type,confirmed_by) VALUES
('50000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',repeat('a',64),'legacy-b','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','electricity_bill','synthetic'),
('50000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002',repeat('b',64),'legacy-a','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','electricity_bill','synthetic');
COMMIT;
