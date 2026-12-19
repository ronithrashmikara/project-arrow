-- Project Arrow | December 19, 2026 | PostgreSQL 16+ design reference
-- Run once in an EMPTY scratch database only. No application migrations or seed changes.
BEGIN;
CREATE SCHEMA arrow_ref;
SET LOCAL search_path = arrow_ref, pg_catalog;
CREATE TABLE property (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  registration_number text UNIQUE,
  district text, category text, rooms integer CHECK (rooms >= 0),
  size_band text, consent_research boolean NOT NULL DEFAULT false
);
CREATE TABLE property_key (
  source text NOT NULL, external_id text NOT NULL,
  property_id bigint NOT NULL REFERENCES property,
  PRIMARY KEY (source, external_id), UNIQUE (source, property_id)
);
-- A submission is a snapshot, not an increment. Never add a seed total to its detail lines.
CREATE TABLE submission (
  property_id bigint REFERENCES property,
  month_start date CHECK (extract(day FROM month_start)=1),
  revision integer DEFAULT 1 CHECK (revision > 0),
  source text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','signed_off','verified','rejected')),
  guest_nights integer NOT NULL CHECK (guest_nights >= 0),
  occupancy integer CHECK (occupancy >= 0), completeness numeric CHECK (completeness BETWEEN 0 AND 100),
  scope1_kg numeric(20,6) NOT NULL CHECK (scope1_kg >= 0),
  scope2_kg numeric(20,6) NOT NULL CHECK (scope2_kg >= 0),
  scope3_kg numeric(20,6) NOT NULL CHECK (scope3_kg >= 0),
  total_kg numeric GENERATED ALWAYS AS (scope1_kg+scope2_kg+scope3_kg) STORED,
  signer_name text, signed_at timestamptz,
  PRIMARY KEY (property_id,month_start,revision),
  FOREIGN KEY (source,property_id) REFERENCES property_key(source,property_id),
  CHECK ((signer_name IS NULL) = (signed_at IS NULL)),
  CHECK (status <> 'signed_off' OR signed_at IS NOT NULL)
);
-- One real-world transaction can have multiple photos or a manual fallback.
CREATE TABLE bill (
  property_id bigint REFERENCES property, bill_key text CHECK (btrim(bill_key) <> ''),
  PRIMARY KEY (property_id,bill_key)
);
CREATE TABLE evidence (
  property_id bigint, bill_key text NOT NULL,
  sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (property_id,sha256),
  FOREIGN KEY (property_id,bill_key) REFERENCES bill
);
CREATE TABLE activity (
  property_id bigint, month_start date, revision integer,
  bill_key text, line_key text CHECK (btrim(line_key) <> ''),
  origin text NOT NULL CHECK (origin IN ('confirmed_utility_bills','manual_activity_entries')),
  source_id uuid NOT NULL, category text NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity >= 0), unit text NOT NULL,
  scope smallint NOT NULL CHECK (scope BETWEEN 1 AND 3),
  factor_version text NOT NULL, kg_per_unit numeric(24,12) NOT NULL CHECK (kg_per_unit >= 0),
  kg_co2e numeric GENERATED ALWAYS AS (round(quantity*kg_per_unit,6)) STORED,
  confirmed_by text NOT NULL CHECK (btrim(confirmed_by) <> ''), confirmed_at timestamptz NOT NULL,
  PRIMARY KEY (property_id,month_start,revision,bill_key,line_key),
  UNIQUE (property_id,month_start,revision,origin,source_id,line_key),
  FOREIGN KEY (property_id,month_start,revision) REFERENCES submission,
  FOREIGN KEY (property_id,bill_key) REFERENCES bill
);
CREATE VIEW monthly_inventory AS
 SELECT DISTINCT ON (property_id,month_start) s.*,
   total_kg / NULLIF(guest_nights,0) AS kg_per_guest_night
 FROM submission s ORDER BY property_id,month_start,revision DESC;
-- Report discrepancies, never silently overwrite snapshots. No join to evidence.
CREATE VIEW reconciliation AS
 SELECT s.property_id,s.month_start,s.revision,s.total_kg,
   sum(a.kg_co2e) AS detail_kg,
   sum(a.kg_co2e) FILTER (WHERE scope=1) AS detail_scope1,
   sum(a.kg_co2e) FILTER (WHERE scope=2) AS detail_scope2,
   sum(a.kg_co2e) FILTER (WHERE scope=3) AS detail_scope3
 FROM submission s LEFT JOIN activity a USING(property_id,month_start,revision)
 GROUP BY s.property_id,s.month_start,s.revision;
COMMIT;
