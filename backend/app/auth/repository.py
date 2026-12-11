from contextlib import closing

from psycopg2.extras import RealDictCursor

from app.auth.identity import current_user_id
from app.common.database import get_connection


def get_user_role(user_id: str):
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "SELECT * FROM user_roles WHERE user_id = %s AND is_active = TRUE",
                (str(user_id),),
            )
            return cursor.fetchone()


def get_all_user_roles():
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                SELECT r.*, h.hotel_name FROM user_roles AS r
                LEFT JOIN hotels AS h ON h.id = r.hotel_id
                ORDER BY r.id
                """
            )
            return cursor.fetchall()


def require_role_manager(cursor, user_id: str):
    # Serialize changes and recheck the acting administrator within the write transaction.
    cursor.execute("SELECT pg_advisory_xact_lock(4481027)")
    cursor.execute(
        "SELECT 1 FROM user_roles WHERE user_id = %s AND role = 'ADMIN' AND is_active",
        (user_id,),
    )
    if cursor.fetchone() is None:
        raise PermissionError("An active administrator role is required.")


def save_user_role(data):
    actor = current_user_id.get()
    target = str(data.user_id)
    if actor is None or actor == target:
        raise PermissionError("You cannot change your own role assignment.")

    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            require_role_manager(cursor, actor)
            if data.hotel_id is not None:
                cursor.execute("SELECT 1 FROM hotels WHERE id = %s", (data.hotel_id,))
                if cursor.fetchone() is None:
                    raise ValueError("Hotel tenant was not found.")
            cursor.execute(
                """
                INSERT INTO user_roles (user_id, role, hotel_id)
                VALUES (%s, %s, %s)
                ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role,
                    hotel_id = EXCLUDED.hotel_id, updated_at = NOW()
                RETURNING *
                """,
                (target, data.role, data.hotel_id),
            )
            return cursor.fetchone()


def set_user_role_status(role_id: int, is_active: bool):
    actor = current_user_id.get()
    if actor is None:
        raise PermissionError("An active administrator role is required.")
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            require_role_manager(cursor, actor)
            cursor.execute("SELECT user_id FROM user_roles WHERE id = %s FOR UPDATE", (role_id,))
            row = cursor.fetchone()
            if row is None:
                return None
            if str(row["user_id"]) == actor:
                raise PermissionError("You cannot change your own access status.")
            cursor.execute(
                "UPDATE user_roles SET is_active = %s, updated_at = NOW() WHERE id = %s RETURNING *",
                (is_active, role_id),
            )
            return cursor.fetchone()
