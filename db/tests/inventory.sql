BEGIN;
DO $$
DECLARE
    h uuid; s uuid; b uuid; g uuid; r uuid; model uuid; f uuid; v uuid;
    month_start date := '2030-01-01';
BEGIN
    INSERT INTO properties(name,pseudonym) VALUES ('Hotel',gen_random_uuid()::text) RETURNING id INTO h;
    INSERT INTO monthly_submissions(property_id,period) VALUES(h,month_start) RETURNING id INTO s;
    INSERT INTO confirmed_utility_bills(document_id,document_type,confirmed_by,property_uuid,submission_id)
        VALUES(gen_random_uuid()::text,'electricity','tester',h,s) RETURNING id INTO b;
    INSERT INTO receipt_groups(property_id,submission_id,receipt_key,bill_id)
        VALUES(h,s,'provider/account/invoice',b) RETURNING id INTO g;
    INSERT INTO evidence(property_id,submission_id,receipt_group_id,file_url,file_hash)
        VALUES(h,s,g,'a','a'),(h,s,g,'b','b'),(h,s,g,'copy','a') ON CONFLICT DO NOTHING;
    IF (SELECT count(*) FROM evidence WHERE receipt_group_id=g)<>2 THEN RAISE EXCEPTION 'Reimport'; END IF;
    SELECT id,version_id INTO STRICT f,v FROM emission_factors LIMIT 1;
    INSERT INTO emission_results(property_id,submission_id,factor_version_id,calculation_version,total_kg,scope2_kg)
        VALUES(h,s,v,'v1',15,15) RETURNING id INTO r;
    INSERT INTO emission_breakdowns VALUES(r,v,f,g::text,30,15),(r,v,f,g::text,30,15) ON CONFLICT DO NOTHING;
    IF (SELECT sum(kg_co2e) FROM emission_breakdowns WHERE result_id=r)<>15 THEN RAISE EXCEPTION 'Double count'; END IF;
    UPDATE monthly_submissions SET status='submitted' WHERE id=s;
    INSERT INTO verifications(submission_id,property_id,decision) VALUES(s,h,'approved');
    BEGIN
        UPDATE emission_results SET total_kg=20 WHERE id=r;
        RAISE EXCEPTION 'Mutation accepted';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Frozen inputs' THEN RAISE; END IF; END;
    INSERT INTO report_exports(property_id,result_id,format,file_url) VALUES(h,r,'pdf','a'),(h,r,'csv','b');
    INSERT INTO forecast_models(name,version) VALUES('test','1') RETURNING id INTO model;
    INSERT INTO forecast_results(property_id,model_id,period,predicted_kg) VALUES(h,model,'2030-02-01',99);
    IF NOT (SELECT count(*)=2 AND count(total_kg)=1 AND sum(total_kg)=15
            FROM inventory_months(h,month_start,'2030-02-01')) THEN RAISE EXCEPTION 'Forecast leaked or gap lost'; END IF;
    IF (SELECT count(*) FROM inventory_months(h,month_start,month_start) i
        JOIN report_exports e USING(result_id) WHERE i.total_kg=15 AND e.result_id=r)<>2 THEN
        RAISE EXCEPTION 'Export mismatch'; END IF;
    s := start_correction(s);
    BEGIN
        UPDATE monthly_submissions SET status='verified' WHERE id=s;
        RAISE EXCEPTION 'Approval reused';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Approval required' THEN RAISE; END IF; END;
    INSERT INTO verifications(submission_id,property_id,decision) VALUES(s,h,'flagged');
    BEGIN
        UPDATE verifications SET decision='approved' WHERE submission_id=s;
        RAISE EXCEPTION 'Draft approval accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM<>'Submit current revision before approval' THEN RAISE; END IF;
    END;
    UPDATE monthly_submissions SET status='submitted' WHERE id=s;
    UPDATE verifications SET decision='approved' WHERE submission_id=s;
    IF NOT EXISTS (SELECT FROM monthly_submissions WHERE id=s AND status='verified') THEN
        RAISE EXCEPTION 'Updated approval did not seal revision';
    END IF;
END $$;
ROLLBACK;
