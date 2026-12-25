"""Restricted read-only shared-schema database session."""

import os
from contextlib import contextmanager
from uuid import UUID

import psycopg2

from app.auth.identity import current_user_id


@contextmanager
def shared_rls_cursor():
    if os.getenv("ARROW_AUTH_MODE") != "supabase":
        raise PermissionError("Supabase authentication is required")

    identity = current_user_id.get()

    if identity is None:
        raise PermissionError("Validated user identity is missing")

    identity = str(UUID(str(identity)))

    password = os.getenv("ARROW_APP_DB_PASSWORD")
    if not password:
        raise RuntimeError("Restricted database password is missing")

    conn = psycopg2.connect(
        host="127.0.0.1",
        port=5432,
        dbname="arrow_test_shared_schema_nadeera",
        user="arrow_app_local",
        password=password,
        connect_timeout=5,
    )

    try:
        with conn.cursor() as cur:
            cur.execute("SET TRANSACTION READ ONLY")
            cur.execute("SET LOCAL ROLE arrow_local_rls_reader")
            cur.execute(
                "SELECT set_config('app.current_user_id', %s, true)",
                (identity,),
            )
            cur.execute("""
                SELECT current_user,
                       row_security_active('public.properties')
            """)
            role, rls_active = cur.fetchone()

            if role != "arrow_local_rls_reader" or not rls_active:
                raise PermissionError("Database RLS is not active")

            yield cur
    finally:
        conn.rollback()
        conn.close()
