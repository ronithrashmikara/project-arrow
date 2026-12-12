BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS emission_factors_code_version_uidx
    ON public.emission_factors (factor_code, version);

ALTER TABLE public.emission_factors
    DROP CONSTRAINT IF EXISTS emission_factors_factor_code_key;

COMMIT;
