\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT current_database();
SELECT status,count(*) FROM public.emission_factors GROUP BY status ORDER BY status;
SELECT category,status,count(*) FROM public.emission_factors WHERE left(factor_code,7)='ARAU26_' GROUP BY category,status ORDER BY category,status;
SELECT factor_code,factor_name,scope,factor_value,factor_unit,status FROM public.emission_factors WHERE left(factor_code,7)='ARAU26_' ORDER BY category,factor_code;
COMMIT;
