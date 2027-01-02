from contextlib import closing
from datetime import date

from psycopg2 import sql
from psycopg2.extras import RealDictCursor

from app.common.database import get_connection


def create_factor(data):
    with closing(get_connection()) as conn:
        with conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO emission_factors (
                    factor_code,
                    factor_name,
                    scope,
                    category,
                    activity_unit,
                    factor_unit,
                    factor_value,
                    source_name,
                    source_reference,
                    version,
                    valid_from,
                    valid_to,
                    status
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s, %s
                )
                RETURNING *
                """,
                (
                    data.factor_code,
                    data.factor_name,
                    data.scope,
                    data.category,
                    data.activity_unit,
                    data.factor_unit,
                    data.factor_value,
                    data.source_name,
                    data.source_reference,
                    data.version,
                    data.valid_from,
                    data.valid_to,
                    data.status
                )
            )
            return cur.fetchone()


def get_all_factors():
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        SELECT *
        FROM emission_factors
        ORDER BY id
        """
    )

    rows = cur.fetchall()

    cur.close()
    conn.close()

    return rows


def get_factor_by_id(factor_id: int):
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        SELECT *
        FROM emission_factors
        WHERE id = %s
        """,
        (factor_id,)
    )

    row = cur.fetchone()

    cur.close()
    conn.close()

    return row


def update_factor(factor_id: int, data):
    nullable = {"source_reference", "valid_from", "valid_to"}
    changes = {
        key: value for key, value in data.model_dump(exclude_unset=True).items()
        if value is not None or key in nullable
    }
    with closing(get_connection()) as conn:
        with conn, conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT * FROM emission_factors WHERE id = %s FOR UPDATE",
                (factor_id,),
            )
            current = cur.fetchone()
            if current is None:
                return None
            if current["status"] != "DRAFT":
                raise ValueError("Only draft factors can be edited. Create a new version.")
            updated = {**current, **changes}
            if updated["valid_from"] and updated["valid_to"] and updated["valid_from"] > updated["valid_to"]:
                raise ValueError("Valid from must be on or before valid to.")
            if not changes:
                return current

            assignments = sql.SQL(", ").join(
                sql.SQL("{} = %s").format(sql.Identifier(field)) for field in changes
            )
            statement = sql.SQL(
                "UPDATE emission_factors SET {}, updated_at = NOW() WHERE id = %s RETURNING *"
            ).format(assignments)
            cur.execute(statement, (*changes.values(), factor_id))
            return cur.fetchone()


def approve_factor(factor_id: int):
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        UPDATE emission_factors
        SET
            status = 'APPROVED',
            updated_at = NOW()
        WHERE id = %s
        RETURNING *
        """,
        (factor_id,)
    )

    row = cur.fetchone()

    conn.commit()
    cur.close()
    conn.close()

    return row


def deactivate_factor(factor_id: int):
    conn = get_connection()
    cur = conn.cursor(cursor_factory=RealDictCursor)

    cur.execute(
        """
        UPDATE emission_factors
        SET
            status = 'INACTIVE',
            updated_at = NOW()
        WHERE id = %s
        RETURNING *
        """,
        (factor_id,)
    )

    row = cur.fetchone()

    conn.commit()
    cur.close()
    conn.close()

    return row

def get_approved_factor_by_code(
    factor_code: str,
    reporting_date: date | None = None,
    factor_version: int | None = None,
):
    reporting_date = reporting_date or date.today()
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                SELECT *
                FROM emission_factors
                WHERE factor_code = %s
                  AND status = 'APPROVED'
                  AND (valid_from IS NULL OR valid_from <= %s)
                  AND (valid_to IS NULL OR valid_to >= %s)
                  AND (%s::integer IS NULL OR version = %s)
                ORDER BY version DESC
                LIMIT 1
                """,
                (factor_code, reporting_date, reporting_date, factor_version, factor_version),
            )
            return cursor.fetchone()


def get_approved_factors():
    with closing(get_connection()) as connection:
        with connection, connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute("SELECT * FROM emission_factors WHERE status = 'APPROVED' ORDER BY factor_code, version DESC")
            return cursor.fetchall()
