BEGIN;

-- The original local schema permitted approved-factor reads without an
-- application identity. Permissive PostgreSQL policies are combined with OR.
-- Remove that legacy policy; 040_access_management.sql supplies its replacement.
DROP POLICY IF EXISTS "Users can view approved factors" ON public.emission_factors;

COMMIT;
