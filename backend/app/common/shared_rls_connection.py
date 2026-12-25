"""Restricted read-only access to the agreed Project Arrow shared schema.

This does not create or approve a role mapping. Explicit config is required;
local test database details are not silently used in integration/staging.
"""
import os
from contextlib import contextmanager
from uuid import UUID

import psycopg2

from app.auth.identity import current_user_id

RESTRICTED_ROLE = "arrow_local_rls_reader"


def restricted_database_config():
    required = (
        "ARROW_SHARED_DB_HOST",
        "ARROW_SHARED_DB_NAME",
        "ARROW_SHARED_DB_USER",
        "ARROW_APP_DB_PASSWORD",
    )
    missing = [key for key in required if not os.getenv(key)]
    if missing:
        raise RuntimeError("Missing explicit shared RLS settings: " + ", ".join(missing))

    user = os.environ["ARROW_SHARED_DB_USER"].strip()
    if user.lower() in {"postgres", "supabase_admin", "service_role"}:
        raise RuntimeError("Restricted shared RLS login required")

    host = os.environ["ARROW_SHARED_DB_HOST"].strip()
    if not host:
        raise RuntimeError("Shared RLS host required")
    try:
        port = int(os.getenv("ARROW_SHARED_DB_PORT", "5432"))
    except ValueError as exc:
        raise RuntimeError("Invalid shared RLS port") from exc
    if not 1 <= port <= 65535:
        raise RuntimeError("Invalid shared RLS port")

    sslmode = os.getenv("ARROW_SHARED_DB_SSLMODE", "verify-full")
    if sslmode not in {"verify-full", "verify-ca", "require", "disable"}:
        raise RuntimeError("Invalid shared RLS SSL mode")
    # Reject insecure external connections; localhost-only dev may opt out.
    if sslmode == "disable" and host not in {"127.0.0.1", "localhost", "::1"}:
        raise RuntimeError("Remote shared RLS databases require SSL")

    config = {
        "host": host,
        "port": port,
        "dbname": os.environ["ARROW_SHARED_DB_NAME"],
        "user": user,
        "password": os.environ["ARROW_APP_DB_PASSWORD"],
        "sslmode": sslmode,
        "connect_timeout": 5,
    }
    if os.getenv("ARROW_SHARED_DB_SSLROOTCERT"):
        config["sslrootcert"] = os.environ["ARROW_SHARED_DB_SSLROOTCERT"]
    return config


@contextmanager
def shared_rls_cursor():
    if os.getenv("ARROW_AUTH_MODE") != "supabase":
        raise PermissionError("Supabase authentication is required")

    identity = current_user_id.get()
    if identity is None:
        raise PermissionError("Validated user identity is missing")
    auth_id = str(UUID(str(identity)))

    connection_config = restricted_database_config()
    connection = psycopg2.connect(**connection_config)
    try:
        with connection.cursor() as cursor:
            cursor.execute("SET TRANSACTION READ ONLY")
            # Check the login itself before switching to the policy reader.
            cursor.execute("""
                SELECT rolsuper, rolbypassrls
                  FROM pg_roles WHERE rolname = session_user
            """)
            login_flags = cursor.fetchone()
            if login_flags != (False, False):
                raise PermissionError("Shared DB login may not bypass RLS")
            cursor.execute("SET LOCAL ROLE arrow_local_rls_reader")
            cursor.execute(
                "SELECT set_config('app.current_user_id', %s, true)",
                (auth_id,),
            )
            cursor.execute("""
                SELECT current_user, row_security_active('public.properties')
            """)
            role, active = cursor.fetchone()
            if role != RESTRICTED_ROLE or not active:
                raise PermissionError("Restricted database RLS is not active")
            yield cursor
    finally:
        connection.rollback()
        connection.close()
