from psycopg2.extras import RealDictCursor

from app.common.database import get_connection


def create_hotel(data):
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        INSERT INTO hotels (
            hotel_name,
            registration_number,
            district,
            email,
            phone
        )
        VALUES (%s, %s, %s, %s, %s)
        RETURNING *
        """,
        (
            data.hotel_name,
            data.registration_number,
            data.district,
            data.email,
            data.phone
        )
    )

    row = cur.fetchone()

    conn.commit()
    cur.close()
    conn.close()

    return row


def get_all_hotels():
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        SELECT *
        FROM hotels
        ORDER BY created_at DESC
        """
    )

    rows = cur.fetchall()

    cur.close()
    conn.close()

    return rows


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
