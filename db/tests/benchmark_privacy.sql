-- After 001-008 in an isolated scratch database. No persistent records.
BEGIN;
DO $$
DECLARE
    hotel uuid;
    submission uuid;
    version_id uuid;
    last_result uuid;
    test_month constant date := DATE '2099-12-01';
BEGIN
    SELECT id INTO STRICT version_id FROM factor_versions WHERE version_number = 1;
    FOR i IN 1..5 LOOP
        INSERT INTO properties(name, pseudonym) VALUES ('Test', gen_random_uuid()::text)
            RETURNING id INTO hotel;
        INSERT INTO monthly_submissions(property_id, period, status, guest_nights)
            VALUES (hotel, test_month, 'submitted', CASE WHEN i = 5 THEN 0 ELSE 10 END)
            RETURNING id INTO submission;
        IF i = 5 AND EXISTS (SELECT FROM vw_district_category_emissions WHERE period = test_month) THEN
            RAISE EXCEPTION 'Four results plus an empty submission must stay hidden';
        END IF;
        INSERT INTO emission_results(property_id, submission_id, factor_version_id, scope1_kg, total_kg, kg_per_guest_night)
            VALUES (hotel, submission, version_id, 20, 20, CASE WHEN i < 5 THEN 2 END)
            RETURNING id INTO last_result;
        BEGIN
            UPDATE emission_results SET property_id = gen_random_uuid() WHERE id=last_result;
            RAISE EXCEPTION 'Mismatched property accepted';
        EXCEPTION WHEN foreign_key_violation THEN NULL; END;
        INSERT INTO verifications(submission_id,property_id,decision) VALUES(submission,hotel,'approved');
    END LOOP;
    IF NOT EXISTS (SELECT FROM vw_district_category_emissions WHERE period = test_month
        AND property_count = 5 AND total_emissions_kg = 100 AND avg_kg_per_guest_night IS NULL) THEN
        RAISE EXCEPTION 'Five totals but only four intensities: suppress the average only';
    END IF;
    submission := start_correction(submission);
    UPDATE monthly_submissions SET guest_nights=10,status='submitted' WHERE id=submission;
    INSERT INTO emission_results(property_id,submission_id,factor_version_id,scope1_kg,total_kg,kg_per_guest_night)
        VALUES (hotel,submission,version_id,20,20,2);
    IF EXISTS (SELECT FROM vw_district_category_emissions WHERE period=test_month) THEN
        RAISE EXCEPTION 'Unapproved revision included'; END IF;
    INSERT INTO verifications(submission_id,property_id,decision) VALUES(submission,hotel,'approved');
    IF NOT EXISTS (SELECT FROM vw_district_category_emissions WHERE period=test_month
        AND avg_kg_per_guest_night=2 AND total_emissions_kg=100) THEN RAISE EXCEPTION 'Missing average'; END IF;
END $$;
ROLLBACK;
