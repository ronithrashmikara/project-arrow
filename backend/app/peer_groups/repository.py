from contextlib import closing

from psycopg2.extras import RealDictCursor

from app.common.database import get_connection


def create_peer_group(data):
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                INSERT INTO peer_groups (group_name, district, hotel_type, min_rooms, max_rooms)
                VALUES (%s, %s, %s, %s, %s) RETURNING *
                """,
                (data.group_name, data.district, data.hotel_type, data.min_rooms, data.max_rooms),
            )
            return cursor.fetchone()


def get_peer_groups(include_inactive: bool = False):
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "SELECT * FROM peer_groups WHERE is_active = TRUE OR %s ORDER BY id",
                (include_inactive,),
            )
            return cursor.fetchall()


def update_peer_group(group_id: int, data):
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                UPDATE peer_groups SET group_name = %s, district = %s, hotel_type = %s,
                    min_rooms = %s, max_rooms = %s, updated_at = NOW()
                WHERE id = %s RETURNING *
                """,
                (data.group_name, data.district, data.hotel_type, data.min_rooms, data.max_rooms, group_id),
            )
            return cursor.fetchone()


def set_peer_group_status(group_id: int, is_active: bool):
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "UPDATE peer_groups SET is_active = %s, updated_at = NOW() WHERE id = %s RETURNING *",
                (is_active, group_id),
            )
            return cursor.fetchone()
