"""Resolve a validated Supabase user against the shared R1 schema.

Fail closed: only active representatives with an active,
RLS-visible representative property membership are supported.
"""

from uuid import UUID

from app.auth.identity import current_user_id
from app.common.shared_rls_connection import shared_rls_cursor


def get_shared_assignment():
    identity = current_user_id.get()

    if not identity:
        return None

    auth_id = str(UUID(str(identity)))

    with shared_rls_cursor() as cur:
        cur.execute("""
            SELECT id, role
            FROM public.users
            WHERE auth_user_id = %s::uuid
              AND is_active = TRUE
        """, (auth_id,))

        users = cur.fetchall()

        # Duplicate identity or missing account: deny.
        if len(users) != 1:
            return None

        user_id, global_role = users[0]

        # Other roles require separate, explicit policy review.
        if global_role != "representative":
            return None

        cur.execute("""
            SELECT 1
            FROM public.property_users
            WHERE user_id = %s::uuid
              AND role = 'representative'
            LIMIT 1
        """, (str(user_id),))

        if cur.fetchone() is None:
            return None

        return {"role": "REPRESENTATIVE"}
