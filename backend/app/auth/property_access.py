"""Property-specific authorization backed by shared PostgreSQL RLS."""

from uuid import UUID

from app.auth.identity import current_user_id
from app.common.shared_rls_connection import shared_rls_cursor


def representative_can_access_property(property_id):
    """Only an authenticated, active representative with membership may pass."""

    identity = current_user_id.get()
    if not identity:
        return False

    auth_id = str(UUID(str(identity)))
    property_id = str(UUID(str(property_id)))

    with shared_rls_cursor() as cur:
        cur.execute("""
            SELECT 1
            FROM public.users u
            JOIN public.property_users pu
              ON pu.user_id = u.id
            JOIN public.properties p
              ON p.id = pu.property_id
            WHERE u.auth_user_id = %s::uuid
              AND u.is_active = TRUE
              AND u.role = 'representative'
              AND pu.role = 'representative'
              AND p.id = %s::uuid
            LIMIT 1
        """, (auth_id, property_id))

        return cur.fetchone() is not None
