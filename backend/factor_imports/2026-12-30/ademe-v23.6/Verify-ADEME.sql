\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT current_database();
SELECT status,count(*) FROM public.emission_factors GROUP BY status ORDER BY status;
SELECT category,status,count(*) FROM public.emission_factors WHERE left(factor_code,8)='ARBC236_' GROUP BY category,status ORDER BY category,status;
SELECT factor_code,factor_name,factor_value,factor_unit,status FROM public.emission_factors WHERE left(factor_code,8)='ARBC236_' AND (factor_name ILIKE '%pineapple%' OR factor_name ILIKE '%banana%' OR factor_name ILIKE '%rice%') ORDER BY factor_name;
COMMIT;
