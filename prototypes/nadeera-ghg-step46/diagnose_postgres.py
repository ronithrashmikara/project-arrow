"""Optional real PostgreSQL schema diagnostics. Does not write or run migrations.

Usage: set DATABASE_URL as an environment variable in a safe terminal,
then `python diagnose_postgres.py`. Never put production service-role
credentials into shared terminals, repository files or screenshots.
"""
import os
import sys
from db_diagnostics import inspect_schema, format_report


def main():
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL is not set. No connection attempted.")
        print("To run local unit tests: python -m unittest discover -s tests -v")
        return 2
    try:
        import psycopg
    except ImportError:
        print("Install optional dependency in a virtual env: python -m pip install 'psycopg[binary]>=3,<4'")
        return 2
    try:
        with psycopg.connect(url, connect_timeout=8) as conn:
            # Ensure the diagnostics run in a non-mutating transaction.
            conn.read_only = True
            report = inspect_schema(conn)
        print(format_report(report))
        print("\nNote: These checks are metadata only. RLS must also be verified with real test users.")
        return 1 if any(x.state == "FAIL" for x in report) else 0
    except Exception as e:
        # Do not print raw connection URLs; drivers may expose connection details.
        print("Database diagnostics could not connect/run. Check credentials, network and permissions.")
        print("Error class:", type(e).__name__)
        return 2


if __name__ == "__main__":
    sys.exit(main())
