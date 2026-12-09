from contextlib import closing

from psycopg2.extras import RealDictCursor

from app.admin.repository import update_hotel_status
from app.audit.service import create_audit_log
from app.common.database import get_connection

HOTEL_STATUSES = {"PENDING", "APPROVED", "REJECTED", "SUSPENDED"}


def set_hotel_status(hotel_id: int, status: str):
    if status not in HOTEL_STATUSES:
        raise ValueError("Invalid hotel status")

    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            updated = update_hotel_status(cursor, hotel_id, status)
            if updated is not None:
                create_audit_log(
                    cursor,
                    user_id=None,
                    action=f"HOTEL_{status}",
                    entity_type="HOTEL",
                    entity_id=hotel_id,
                    details={"status": status},
                )
            return updated
