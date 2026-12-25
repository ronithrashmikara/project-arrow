-- Apply once after 007. Existing duplicates or inconsistent tenant IDs abort the transaction.
BEGIN;
ALTER TABLE monthly_submissions
    ADD COLUMN revision_number integer NOT NULL DEFAULT 1 CHECK (revision_number > 0),
    ADD COLUMN is_current boolean NOT NULL DEFAULT true,
    ADD UNIQUE (id, property_id),
    ADD UNIQUE (property_id, period, revision_number),
    ADD CHECK (extract(day FROM period) = 1),
    DROP CONSTRAINT uq_monthly_submissions_property_period;
CREATE UNIQUE INDEX one_current_month ON monthly_submissions(property_id, period) WHERE is_current;
CREATE VIEW submission_revisions WITH (security_invoker=true) AS
    SELECT * FROM monthly_submissions WHERE NOT is_current;

ALTER TABLE emission_results
    ADD COLUMN calculation_version text NOT NULL DEFAULT 'legacy' CHECK (btrim(calculation_version) <> ''),
    DROP CONSTRAINT uq_emission_results_submission_version,
    ADD UNIQUE (submission_id, factor_version_id, calculation_version),
    ADD UNIQUE (id, property_id),
    ADD UNIQUE (id, factor_version_id);
ALTER TABLE emission_factors ADD UNIQUE (id, version_id);
ALTER TABLE verifications ADD FOREIGN KEY (submission_id, property_id)
    REFERENCES monthly_submissions(id, property_id);

-- A correction gets a new submission ID. Never carry approvals or derived totals forward.
CREATE FUNCTION start_correction(previous_id uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE prior monthly_submissions; next_id uuid;
BEGIN
    UPDATE monthly_submissions SET is_current=false
    WHERE id=previous_id AND is_current AND status IN ('verified','locked','rejected')
    RETURNING * INTO STRICT prior;
    INSERT INTO monthly_submissions(property_id, period, revision_number, guest_nights, guests, employees, delegate_days)
    VALUES (prior.property_id, prior.period, prior.revision_number+1, prior.guest_nights,
            prior.guests, prior.employees, prior.delegate_days) RETURNING id INTO next_id;
    RETURN next_id;
END $$;

CREATE FUNCTION protect_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='INSERT' THEN
        IF NEW.status IN ('verified','locked') THEN RAISE EXCEPTION 'Approval required'; END IF;
        RETURN NEW;
    END IF;
    IF NOT OLD.is_current OR (OLD.status IN ('verified','locked') AND TG_OP='DELETE') THEN
        RAISE EXCEPTION 'Frozen revision';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    IF (NEW.id,NEW.property_id,NEW.period,NEW.revision_number) IS DISTINCT FROM
       (OLD.id,OLD.property_id,OLD.period,OLD.revision_number) THEN RAISE EXCEPTION 'Immutable revision key'; END IF;
    IF OLD.status IN ('verified','locked') AND
       ((to_jsonb(NEW)-'is_current'-'status') <> (to_jsonb(OLD)-'is_current'-'status') OR
        NEW.status NOT IN (OLD.status,'locked')) THEN RAISE EXCEPTION 'Use start_correction'; END IF;
    IF NEW.status IN ('verified','locked') AND OLD.status NOT IN ('verified','locked') AND
       (SELECT decision FROM verifications WHERE submission_id=NEW.id ORDER BY decided_at DESC,id DESC LIMIT 1)
       IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Approval required'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER revision_guard BEFORE INSERT OR UPDATE OR DELETE ON monthly_submissions
    FOR EACH ROW EXECUTE FUNCTION protect_revision();

-- Record the approval and seal the inputs in the same transaction.

CREATE FUNCTION seal_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.decision='approved' THEN
        UPDATE monthly_submissions SET status='verified' WHERE id=NEW.submission_id
            AND is_current AND status IN ('submitted','under_review');
        IF NOT FOUND THEN RAISE EXCEPTION 'Submit current revision before approval'; END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER on_approval AFTER INSERT ON verifications FOR EACH ROW EXECUTE FUNCTION seal_approval();

CREATE FUNCTION guard_month_input() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' AND OLD.submission_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM monthly_submissions WHERE id=OLD.submission_id AND is_current
        AND status NOT IN ('verified','locked') FOR UPDATE) THEN RAISE EXCEPTION 'Frozen inputs'; END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    IF NEW.submission_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM monthly_submissions WHERE id=NEW.submission_id AND is_current
        AND status NOT IN ('verified','locked') FOR UPDATE) THEN RAISE EXCEPTION 'Frozen inputs'; END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER freeze_decision BEFORE INSERT OR UPDATE OR DELETE ON verifications
    FOR EACH ROW EXECUTE FUNCTION guard_month_input();

-- One canonical bill per stable provider/account/invoice key within a revision.
ALTER TABLE confirmed_utility_bills ADD UNIQUE (id, submission_id, property_uuid);
CREATE TABLE receipt_groups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id uuid NOT NULL,
    submission_id uuid NOT NULL,
    receipt_key text NOT NULL CHECK (btrim(receipt_key) <> ''),
    bill_id uuid NOT NULL UNIQUE,
    FOREIGN KEY (bill_id,submission_id,property_id) REFERENCES confirmed_utility_bills(id,submission_id,property_uuid),
    UNIQUE (submission_id,receipt_key), UNIQUE (id,submission_id,property_id)
);
ALTER TABLE evidence ADD COLUMN receipt_group_id uuid,
    ADD CHECK (receipt_group_id IS NULL OR submission_id IS NOT NULL),
    ADD FOREIGN KEY (receipt_group_id,submission_id,property_id) REFERENCES receipt_groups(id,submission_id,property_id);
CREATE UNIQUE INDEX evidence_once ON evidence(property_id,submission_id,file_hash) NULLS NOT DISTINCT;
DO $$
DECLARE t text; tenant text;
BEGIN
    FOREACH t IN ARRAY ARRAY['energy_entries','water_entries','food_purchases','waste_entries','evidence',
        'receipt_groups','manual_activity_entries','confirmed_utility_bills','ocr_drafts','emission_results'] LOOP
        tenant := CASE WHEN t IN ('manual_activity_entries','confirmed_utility_bills','ocr_drafts')
                       THEN 'property_uuid' ELSE 'property_id' END;
        EXECUTE format('ALTER TABLE %I ADD CHECK (submission_id IS NULL OR %I IS NOT NULL),
            ADD FOREIGN KEY (submission_id,%I) REFERENCES monthly_submissions(id,property_id)',t,tenant,tenant);
        EXECUTE format('CREATE TRIGGER freeze_input BEFORE INSERT OR UPDATE OR DELETE ON %I
            FOR EACH ROW EXECUTE FUNCTION guard_month_input()',t);
    END LOOP;
END $$;

CREATE TABLE unit_conversions (
    from_unit text NOT NULL, to_unit text NOT NULL, multiplier numeric(24,12) NOT NULL CHECK(multiplier>0),
    PRIMARY KEY(from_unit,to_unit), CHECK(from_unit<>to_unit)
);
INSERT INTO unit_conversions VALUES ('MWh','kWh',1000),('t','kg',1000),('g','kg',0.001),('L','m3',0.001);
CREATE TABLE emission_breakdowns (
    result_id uuid NOT NULL, factor_version_id uuid NOT NULL, factor_id uuid NOT NULL,
    activity_key text NOT NULL, quantity numeric NOT NULL CHECK(quantity>=0),
    kg_co2e numeric NOT NULL CHECK(kg_co2e>=0), PRIMARY KEY(result_id,activity_key),
    FOREIGN KEY(result_id,factor_version_id) REFERENCES emission_results(id,factor_version_id),
    FOREIGN KEY(factor_id,factor_version_id) REFERENCES emission_factors(id,version_id)
);
CREATE FUNCTION guard_breakdown() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='UPDATE' AND OLD.result_id<>NEW.result_id THEN RAISE EXCEPTION 'Cannot move breakdown'; END IF;
    IF NOT EXISTS (SELECT FROM monthly_submissions s JOIN emission_results r ON s.id=r.submission_id
        WHERE r.id=coalesce(NEW.result_id,OLD.result_id) AND s.is_current AND s.status NOT IN ('verified','locked')
        FOR UPDATE OF s) THEN RAISE EXCEPTION 'Frozen breakdown'; END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER freeze_breakdown BEFORE INSERT OR UPDATE OR DELETE ON emission_breakdowns
    FOR EACH ROW EXECUTE FUNCTION guard_breakdown();
CREATE TABLE forecast_models (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, version text NOT NULL,
    metrics jsonb NOT NULL DEFAULT '{}', UNIQUE(name,version)
);
CREATE TABLE forecast_results (
    property_id uuid NOT NULL REFERENCES properties, model_id uuid NOT NULL REFERENCES forecast_models,
    generated_at timestamptz NOT NULL DEFAULT now(), period date NOT NULL CHECK(extract(day FROM period)=1),
    predicted_kg numeric(16,4) NOT NULL CHECK(predicted_kg>=0),
    PRIMARY KEY(property_id,model_id,generated_at,period)
);
CREATE TABLE report_exports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid NOT NULL, result_id uuid NOT NULL,
    format text NOT NULL CHECK(format IN ('pdf','csv')), file_url text NOT NULL,
    exported_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(result_id,property_id) REFERENCES emission_results(id,property_id)
);

-- Default deny direct client access until application policies are installed.
ALTER TABLE receipt_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE emission_breakdowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecast_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecast_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_exports ENABLE ROW LEVEL SECURITY;
REVOKE EXECUTE ON FUNCTION start_correction(uuid) FROM PUBLIC;

CREATE OR REPLACE VIEW vw_monthly_property_summary WITH (security_invoker=true) AS
SELECT ms.property_id,p.pseudonym,d.name AS district_name,sc.name AS category_name,p.size_band,
       ms.period,ms.guest_nights,ms.status,ms.completeness_pct,r.scope1_kg,r.scope2_kg,r.scope3_kg,
       r.total_kg,r.kg_per_guest_night,r.is_estimated,ms.id AS submission_id,ms.revision_number,
       r.id AS result_id,r.calculation_version,r.factor_version_id
FROM monthly_submissions ms JOIN properties p ON p.id=ms.property_id
LEFT JOIN districts d ON d.id=p.district_id LEFT JOIN sltda_categories sc ON sc.id=p.category_id
LEFT JOIN LATERAL (SELECT * FROM emission_results er WHERE er.submission_id=ms.id AND er.property_id=ms.property_id
                   ORDER BY er.calculated_at DESC,er.id DESC LIMIT 1) r ON true
WHERE ms.is_current;

CREATE FUNCTION inventory_months(hotel uuid, first_month date, last_month date)
RETURNS TABLE(period date,revision_number integer,result_id uuid,total_kg numeric,guest_nights integer)
LANGUAGE sql STABLE SECURITY INVOKER AS $$
    SELECT m::date,s.revision_number,s.result_id,s.total_kg,s.guest_nights
    FROM generate_series(date_trunc('month',first_month::timestamp),date_trunc('month',last_month::timestamp),interval '1 month') m
    LEFT JOIN vw_monthly_property_summary s ON s.property_id=hotel AND s.period=m::date
        AND s.status IN ('verified','locked') AND NOT s.is_estimated
    ORDER BY m
$$;
COMMIT;
