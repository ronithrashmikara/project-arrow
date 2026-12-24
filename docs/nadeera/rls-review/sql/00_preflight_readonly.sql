-- READ-ONLY Supabase SQL Editor preflight (no writes)
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       COUNT(p.polname) AS policy_count
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_policy p ON p.polrelid = c.oid
WHERE n.nspname='public' AND c.relkind='r'
AND c.relname IN ('users','properties','property_users','monthly_submissions',
                  'energy_entries','evidence','emission_results','audit_logs',
                  'factor_versions','emission_factors')
GROUP BY c.relname,c.relrowsecurity ORDER BY c.relname;

-- Check for an explicit public.users -> auth.users foreign key (absence
-- does not disprove a code-enforced mapping).
SELECT tc.table_name, kcu.column_name, ccu.table_schema AS referenced_schema,
       ccu.table_name AS referenced_table, ccu.column_name AS referenced_column
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema
JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name AND ccu.table_schema=tc.table_schema
WHERE tc.table_schema='public' AND tc.table_name='users'
AND tc.constraint_type='FOREIGN KEY';
