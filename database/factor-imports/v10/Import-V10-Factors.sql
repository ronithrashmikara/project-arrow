\set ON_ERROR_STOP on
\if :{?apply}
\else
  \set apply false
\endif
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $check$
BEGIN
    IF current_database() <> 'project_arrow_db' THEN
        RAISE EXCEPTION 'Wrong database: %. Expected project_arrow_db.', current_database();
    END IF;
END;
$check$;
CREATE TEMP TABLE arrow_factor_stage (
    factor_code text NOT NULL,
    factor_name text NOT NULL,
    scope smallint NOT NULL CHECK (scope IN (1,2,3)),
    category text NOT NULL,
    activity_unit text NOT NULL,
    factor_unit text NOT NULL,
    factor_value numeric NOT NULL CHECK (factor_value > 0 AND factor_value::text NOT IN ('NaN','Infinity','-Infinity')),
    source_name text NOT NULL,
    source_reference text,
    version integer NOT NULL CHECK (version >= 1),
    valid_from date,
    valid_to date,
    status text NOT NULL CHECK (status = 'DRAFT'),
    PRIMARY KEY (factor_code,version),
    CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to),
    CHECK (factor_unit IN ('kgCO2e/' || activity_unit, 'kgCO2/' || activity_unit))
) ON COMMIT DROP;
\copy arrow_factor_stage (factor_code,factor_name,scope,category,activity_unit,factor_unit,factor_value,source_name,source_reference,version,valid_from,valid_to,status) FROM 'Arrow-V10-Factors-DRAFT.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8')
DO $check$
BEGIN
  IF (SELECT count(*) FROM pg_temp.arrow_factor_stage) <> 177 THEN
    RAISE EXCEPTION 'Expected exactly 177 source records';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp.arrow_factor_stage
      WHERE btrim(factor_code) = '' OR btrim(factor_name) = '' OR btrim(category) = ''
        OR btrim(source_name) = '' OR btrim(activity_unit) = '' OR source_reference IS NULL OR btrim(source_reference) = '') THEN
    RAISE EXCEPTION 'Blank required metadata';
  END IF;
END;
$check$;
\if :apply
    -- Serialize with other writers; do not change existing factor records.
    LOCK TABLE public.emission_factors IN SHARE ROW EXCLUSIVE MODE;
\endif
-- Check collisions: an existing identical row can be skipped (even if approved
-- after a separate authorized review); differing data or duplicate live keys stop.
DO $check$
BEGIN
  IF EXISTS (
      SELECT 1 FROM public.emission_factors f JOIN pg_temp.arrow_factor_stage s
        ON f.factor_code=s.factor_code AND f.version=s.version
      GROUP BY f.factor_code,f.version HAVING count(*)>1
  ) THEN
    RAISE EXCEPTION 'Existing duplicate factor key; review before importing';
  END IF;
  IF EXISTS (
      SELECT 1 FROM public.emission_factors f JOIN pg_temp.arrow_factor_stage s
        ON f.factor_code=s.factor_code AND f.version=s.version
      WHERE ROW(f.factor_name::text,f.scope,f.category::text,f.activity_unit::text,
        f.factor_unit::text,f.factor_value,f.source_name,f.source_reference,
        f.valid_from,f.valid_to)
      IS DISTINCT FROM ROW(s.factor_name,s.scope,s.category,s.activity_unit,
        s.factor_unit,s.factor_value,s.source_name,s.source_reference,
        s.valid_from,s.valid_to)
  ) THEN
    RAISE EXCEPTION 'Existing factor key has different metadata or value; no changes made';
  END IF;
END;
$check$;
CREATE TEMP TABLE arrow_skip_keys ON COMMIT DROP AS
SELECT DISTINCT s.factor_code,s.version
FROM pg_temp.arrow_factor_stage s JOIN public.emission_factors f
ON s.scope=f.scope AND lower(btrim(s.category))=lower(btrim(f.category))
AND s.activity_unit=f.activity_unit AND s.factor_value=f.factor_value
AND ((s.category='electricity' AND f.factor_unit IN ('kgCO2/kWh','kgCO2e/kWh'))
  OR (s.category='diesel' AND f.factor_unit=s.factor_unit)
  OR (s.category='waste' AND f.factor_unit=s.factor_unit))
WHERE NOT EXISTS (SELECT 1 FROM public.emission_factors e WHERE e.factor_code=s.factor_code AND e.version=s.version);
SELECT s.factor_code,s.factor_name,s.factor_value,s.factor_unit,
       'Existing numeric overlap - review separately' AS note
FROM pg_temp.arrow_factor_stage s JOIN pg_temp.arrow_skip_keys k USING(factor_code,version)
ORDER BY s.factor_code;
SELECT status, count(*) AS before_count FROM public.emission_factors GROUP BY status ORDER BY status;
SELECT count(*) AS csv_records,
       count(*) FILTER (WHERE f.id IS NULL AND k.factor_code IS NULL) AS records_to_insert,
       count(*) FILTER (WHERE k.factor_code IS NOT NULL) AS numeric_overlap_skipped,
       count(*) FILTER (WHERE f.id IS NOT NULL) AS identical_existing_keys
FROM pg_temp.arrow_factor_stage s LEFT JOIN public.emission_factors f
  ON f.factor_code=s.factor_code AND f.version=s.version
LEFT JOIN pg_temp.arrow_skip_keys k ON k.factor_code=s.factor_code AND k.version=s.version;
\if :apply
    CREATE TEMP TABLE arrow_approved_snapshot ON COMMIT DROP AS
      SELECT to_jsonb(f) AS row_data FROM public.emission_factors f WHERE status='APPROVED';
    CREATE TEMP TABLE arrow_missing_keys ON COMMIT DROP AS
      SELECT s.factor_code,s.version FROM pg_temp.arrow_factor_stage s
      WHERE NOT EXISTS (SELECT 1 FROM public.emission_factors f WHERE f.factor_code=s.factor_code AND f.version=s.version)
      AND NOT EXISTS (SELECT 1 FROM pg_temp.arrow_skip_keys k WHERE k.factor_code=s.factor_code AND k.version=s.version);
    WITH inserted AS (
      INSERT INTO public.emission_factors
      (factor_code,factor_name,scope,category,activity_unit,factor_unit,factor_value,
       source_name,source_reference,version,valid_from,valid_to,status)
      SELECT s.factor_code,s.factor_name,s.scope,s.category,s.activity_unit,s.factor_unit,s.factor_value,
             s.source_name,s.source_reference,s.version,s.valid_from,s.valid_to,'DRAFT'
      FROM pg_temp.arrow_factor_stage s JOIN pg_temp.arrow_missing_keys m USING (factor_code,version)
      RETURNING id
    )
    SELECT count(*) AS draft_rows_inserted FROM inserted;
    DO $check$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_temp.arrow_missing_keys m LEFT JOIN public.emission_factors f
          ON f.factor_code=m.factor_code AND f.version=m.version
        GROUP BY m.factor_code,m.version
        HAVING count(f.id)<>1 OR count(f.id) FILTER (WHERE f.status='DRAFT')<>1
      ) THEN RAISE EXCEPTION 'New records must each be exactly one DRAFT row'; END IF;
      IF EXISTS (
        SELECT 1 FROM (
          (SELECT to_jsonb(f) AS row_data FROM public.emission_factors f WHERE status='APPROVED'
           EXCEPT ALL SELECT row_data FROM pg_temp.arrow_approved_snapshot)
          UNION ALL
          (SELECT row_data FROM pg_temp.arrow_approved_snapshot
           EXCEPT ALL SELECT to_jsonb(f) FROM public.emission_factors f WHERE status='APPROVED')
        ) changed
      ) THEN RAISE EXCEPTION 'Approved records changed; rolling back'; END IF;
      IF EXISTS (
        SELECT 1 FROM public.emission_factors f JOIN pg_temp.arrow_factor_stage s
          ON f.factor_code=s.factor_code AND f.version=s.version
        WHERE ROW(f.factor_name::text,f.scope,f.category::text,f.activity_unit::text,
          f.factor_unit::text,f.factor_value,f.source_name,f.source_reference,f.valid_from,f.valid_to)
        IS DISTINCT FROM ROW(s.factor_name,s.scope,s.category,s.activity_unit,
          s.factor_unit,s.factor_value,s.source_name,s.source_reference,s.valid_from,s.valid_to)
      ) THEN RAISE EXCEPTION 'Stored metadata differs from source; rolling back'; END IF;
    END;
    $check$;
    SELECT status,count(*) AS after_count FROM public.emission_factors GROUP BY status ORDER BY status;
    SELECT category,count(*) AS imported_library_keys FROM pg_temp.arrow_factor_stage GROUP BY category ORDER BY category;
    COMMIT;
    \echo DRAFT IMPORT COMMITTED. Existing approvals preserved.
\else
    ROLLBACK;
    \echo PREVIEW COMPLETE. No permanent records inserted.
\endif
