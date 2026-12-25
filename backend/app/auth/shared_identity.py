"""Shared-schema identity lookup. Does not grant API access."""

from contextlib import closing
from uuid import UUID

from psycopg2.extras import RealDictCursor

from app.common.database import get_connection


class SharedIdentityUnavailable(RuntimeError):
    pass


def lookup_shared_identity(auth_user_id: str):
    """
    auth_user_id MUST originate from validated Supabase Auth.
    Returns None if there is no active application user.

    Requires the reviewed users.auth_user_id migration.
    Does not translate roles or authorize a property.
    """
    auth_id = str(UUID(auth_user_id))

    try:
        with closing(get_connection()) as connection:
            with connection:
                with connection.cursor(
                    cursor_factory=RealDictCursor
                ) as cursor:
                    cursor.execute(
                        """
                        SELECT id, role, is_active
                        FROM public.users
                        WHERE auth_user_id = %s::uuid
                        """,
                        (auth_id,),
                    )
                    user = cursor.fetchone()

                    if not user or not user["is_active"]:
                        return None

                    cursor.execute(
                        """
                        SELECT property_id, role
                        FROM public.property_users
                        WHERE user_id = %s::uuid
                        ORDER BY property_id
                        """,
                        (str(user["id"]),),
                    )
                    memberships = cursor.fetchall()

                    return {
                        "user_id": str(user["id"]),
                        "global_role": user["role"],
                        "properties": [
                            {
                                "property_id": str(row["property_id"]),
                                "role": row["role"],
                            }
                            for row in memberships
                        ],
                    }
    except Exception as exc:
        # Never silently fall back to a legacy role
        # when shared identity lookup fails.
        raise SharedIdentityUnavailable(
            "Shared identity lookup failed"
        ) from exc
