# Phase 1: review and isolated RLS lab

1. Read SECURITY_ARCHITECTURE.md and ROLE_PERMISSION_MATRIX.md.
2. Do not run the lab on the Project Arrow database. Create a new empty local PostgreSQL database named `arrow_security_test_phase1` using pgAdmin; connect to that database using your local setup administrator.
3. Verify `SELECT current_database();` returns exactly `arrow_security_test_phase1`.
4. In its Query Tool, open `rls_policy_lab.sql` and run the entire file, not individual sections. It creates a temporary test schema and NOLOGIN role inside a transaction, checks synthetic roles and rolls all changes back. It refuses any other DB name and existing demo objects. If it errors, run ROLLBACK in that test session; do not bypass checks.
5. Success is a NOTICE with all assertion checks passed followed by ROLLBACK. Retain sanitized Messages output and identify the commit. The test uses SET LOCAL ROLE from the local setup administrator for test simulation only; never grant this ability to application users.
6. Use SECURITY_ACCEPTANCE.md during team staging; pending means not executed. No live migrations are provided.

The SQL lab is educational and isolated, not a migration or proof of production security. Shared schema mapping and team approval are required before adapting policies.
