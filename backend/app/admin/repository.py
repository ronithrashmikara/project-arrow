from contextlib import closing, contextmanager

from psycopg2.extras import RealDictCursor

from app.common.database import get_connection


def create_hotel(data):
    with closing(get_connection()) as conn, conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(
            """
            INSERT INTO hotels (hotel_name, registration_number, district, email, phone)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING *
            """,
            (data.hotel_name, data.registration_number, data.district, data.email, data.phone),
        )
        return cur.fetchone()


def get_all_hotels():
    with closing(get_connection()) as conn, conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("SELECT * FROM hotels ORDER BY created_at DESC")
        return cur.fetchall()


def update_hotel_status(cur, hotel_id: int, status: str):

    cur.execute(
        """
        UPDATE hotels
        SET
            status = %s,
            updated_at = NOW()
        WHERE id = %s
        RETURNING *
        """,
        (
            status,
            hotel_id
        )
    )

    return cur.fetchone()


def lock_hotel(cursor, hotel_id: int):
    cursor.execute("SELECT * FROM hotels WHERE id = %s FOR UPDATE", (hotel_id,))
    return cursor.fetchone()


def update_registration_verification(cursor, hotel_id: int, data):
    cursor.execute(
        """
        UPDATE hotels
        SET registration_number = COALESCE(%s, registration_number),
            registration_verification_status = %s,
            registration_verification_reference = %s,
            registration_checked_at = NOW(),
            registration_valid_to = %s,
            updated_at = NOW()
        WHERE id = %s
        RETURNING *
        """,
        (data.registration_number or None, data.status, data.reference, data.valid_to if data.status == "VERIFIED" else None, hotel_id),
    )
    return cursor.fetchone()


class _PostgresHotelChange:
    """All lock/check/write statements share the same transaction cursor."""

    def __init__(self, cursor):
        self.cursor = cursor

    def lock_hotel(self, hotel_id):
        return lock_hotel(self.cursor, hotel_id)

    def update_status(self, hotel_id, status):
        return update_hotel_status(self.cursor, hotel_id, status)

    def update_verification(self, hotel_id, data):
        return update_registration_verification(self.cursor, hotel_id, data)


class PostgresHotelStore:
    def list_hotels(self):
        return get_all_hotels()

    def create_hotel(self, data):
        return create_hotel(data)

    @contextmanager
    def transaction(self):
        with closing(get_connection()) as conn, conn, conn.cursor(cursor_factory=RealDictCursor) as cursor:
            yield _PostgresHotelChange(cursor)
