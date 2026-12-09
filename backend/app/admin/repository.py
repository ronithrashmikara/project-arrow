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
