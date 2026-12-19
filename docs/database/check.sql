-- Run after arrow-reference.sql on an empty scratch database.
BEGIN;
SET LOCAL search_path = arrow_ref, pg_catalog;
DO $$
DECLARE p bigint;
BEGIN
 INSERT INTO property(name) VALUES ('Reference only') RETURNING id INTO p;
 INSERT INTO property_key VALUES ('r3','example',p);
 INSERT INTO submission(property_id,month_start,source,guest_nights,scope1_kg,scope2_kg,scope3_kg)
 VALUES(p,'2026-01-01','r3',10,0,50,0);
 INSERT INTO bill VALUES(p,'supplier:invoice:001');
 INSERT INTO evidence VALUES(p,'supplier:invoice:001',repeat('a',64)),(p,'supplier:invoice:001',repeat('b',64));
 INSERT INTO activity VALUES(p,'2026-01-01',1,'supplier:invoice:001','power','confirmed_utility_bills',
   gen_random_uuid(),'electricity',100,'kWh',2,'example-only',0.5,DEFAULT,'reviewer',now());
 INSERT INTO activity(property_id,month_start,revision,bill_key,line_key,origin,source_id,category,quantity,unit,scope,factor_version,kg_per_unit,confirmed_by,confirmed_at) SELECT property_id,month_start,revision,bill_key,line_key,origin,source_id,
   category,quantity,unit,scope,factor_version,kg_per_unit,confirmed_by,confirmed_at
 FROM activity WHERE property_id=p ON CONFLICT DO NOTHING;
 IF (SELECT detail_kg FROM reconciliation WHERE property_id=p) IS DISTINCT FROM 50 THEN
   RAISE EXCEPTION 'Repeated receipt or second photo changed the total'; END IF;
 INSERT INTO submission(property_id,month_start,revision,source,guest_nights,scope1_kg,scope2_kg,scope3_kg)
 VALUES(p,'2026-01-01',2,'r3',0,0,49,0);
 IF NOT EXISTS(SELECT FROM monthly_inventory WHERE property_id=p AND revision=2 AND status='draft'
   AND signed_at IS NULL AND kg_per_guest_night IS NULL) THEN RAISE EXCEPTION 'Bad revision'; END IF;
END $$;
ROLLBACK;
