"""Initialize an empty, dedicated PostgreSQL database for integration tests."""

import os
from pathlib import Path

import psycopg2

BASE = Path(__file__).resolve().parents[2]
MIGRATIONS = ("020_factor_versions.sql", "030_registration_audit.sql", "040_access_management.sql", "050_admin_security.sql")


def main():
    database = os.environ.get("DB_NAME", "")
    if os.environ.get("ARROW_TEST_DATABASE") != "1" or not database.startswith("arrow_test_"):
        raise SystemExit("Use an empty arrow_test_* database and set ARROW_TEST_DATABASE=1.")

    with psycopg2.connect(
        host=os.environ.get("DB_HOST", "127.0.0.1"),
        port=os.environ.get("DB_PORT", "5432"),
        dbname=database,
        user=os.environ["DB_USER"],
        password=os.environ.get("DB_PASSWORD"),
    ) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT current_database(), to_regclass('public.hotels')")
            actual_database, existing = cursor.fetchone()
            if actual_database != database or existing is not None:
                raise SystemExit("The test database must be empty.")
            cursor.execute(Path(__file__).with_name("schema_fixture.sql").read_text(encoding="utf-8"))
            # Reproduce the permissive factor policy in the original database dump.
            cursor.execute("""
                CREATE POLICY "Users can view approved factors"
                ON public.emission_factors FOR SELECT USING (status = 'APPROVED');
            """)
            for migration in MIGRATIONS:
                cursor.execute((BASE / "sql" / migration).read_text(encoding="utf-8"))
            # The test role has no ownership of public tables, so its reads and writes exercise RLS.
            cursor.execute("""
                DO $$ BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'arrow_test_api') THEN
                        CREATE ROLE arrow_test_api LOGIN PASSWORD 'arrow-test-only';
                    END IF;
                END $$;
                GRANT USAGE ON SCHEMA public TO arrow_test_api;
                GRANT SELECT, INSERT, UPDATE ON public.hotels, public.emission_factors,
                    public.peer_groups, public.user_roles TO arrow_test_api;
                GRANT SELECT ON public.audit_logs TO arrow_test_api;
                GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO arrow_test_api;
            """)
    print("Synthetic Admin test schema and four migrations installed.")


if __name__ == "__main__":
    main()
