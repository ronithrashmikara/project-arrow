from contextlib import closing

from app.common.database import get_connection
from psycopg2.extras import Json, RealDictCursor


def create_audit_log(
    cur,
    user_id,
    action: str,
    entity_type: str,
    entity_id=None,
    details=None
):
    cur.execute(
        """
        INSERT INTO audit_logs (
            user_id,
            action,
            entity_type,
            entity_id,
            details
        )
        VALUES (%s, %s, %s, %s, %s)
        RETURNING *
        """,
        (
            user_id,
            action,
            entity_type,
            str(entity_id)
            if entity_id is not None
            else None,
            Json(details)
            if details is not None
            else None
        )
    )

    return cur.fetchone()


def get_audit_logs():
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        SELECT *
        FROM audit_logs
        ORDER BY created_at DESC
        """
    )

    rows = cur.fetchall()

    cur.close()
    conn.close()

    return rows

def get_audit_page(search, action, entity_type, from_date, to_date, limit, offset):
    """Return a bounded audit page and its filtered total, without changing records."""
    clauses = []
    parameters = []
    if search.strip():
        clauses.append("""strpos(lower(concat_ws(' ', action, entity_type, entity_id,
                         user_id::text)), lower(%s)) > 0""")
        parameters.append(search.strip())
    if action.strip():
        clauses.append("action = %s")
        parameters.append(action.strip())
    if entity_type.strip():
        clauses.append("entity_type = %s")
        parameters.append(entity_type.strip())
    if from_date:
        clauses.append("created_at >= (%s::date::timestamp AT TIME ZONE 'UTC')")
        parameters.append(from_date)
    if to_date:
        clauses.append("created_at < ((%s::date + 1)::timestamp AT TIME ZONE 'UTC')")
        parameters.append(to_date)
    where = " WHERE " + " AND ".join(clauses) if clauses else ""
    with closing(get_connection()) as conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("SELECT count(*) AS total FROM audit_logs" + where, parameters)
        total = cur.fetchone()["total"]
        cur.execute("SELECT * FROM audit_logs" + where +
                    " ORDER BY created_at DESC, id DESC LIMIT %s OFFSET %s",
                    [*parameters, limit, offset])
        return {"items": cur.fetchall(), "total": total, "limit": limit, "offset": offset}
