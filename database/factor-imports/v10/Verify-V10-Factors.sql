\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT current_database();
SELECT status, count(*) FROM public.emission_factors GROUP BY status ORDER BY status;
SELECT btrim(category) AS category, status, count(*) FROM public.emission_factors
WHERE factor_code LIKE 'ARNZ26_%' OR factor_code LIKE 'AREPA25_GRID_%'
OR factor_code LIKE 'AREPA25_ST_%' OR factor_code LIKE 'ARSL10_%' OR factor_code LIKE 'ARLA10_%'
GROUP BY btrim(category),status ORDER BY category,status;
SELECT factor_code, factor_name, factor_value, factor_unit, status
FROM public.emission_factors WHERE factor_code LIKE 'ARSL10_%' ORDER BY factor_code;
COMMIT;
