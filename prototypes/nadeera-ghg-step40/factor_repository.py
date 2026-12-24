"""Read-only approved emission-factor lookup for Project Arrow migration 004.

This is a prototype adapter, not a complete authenticated API. The supplied DB
connection MUST be restricted to read access by the caller; do not connect with
Supabase service-role credentials from a browser or untrusted client.
"""
from uuid import UUID
from carbon_engine import Factor

SQL_APPROVED_FACTOR = """
SELECT ef.activity_type, ef.scope, ef.unit, ef.kg_co2e_per_unit,
       ef.version_id
FROM public.emission_factors AS ef
JOIN public.factor_versions AS fv ON fv.id = ef.version_id
WHERE ef.version_id = %s
  AND ef.activity_type = %s
  AND ef.unit = %s
  AND ef.scope = %s
  AND fv.is_active = TRUE
  AND fv.published_at IS NOT NULL
  AND ef.source IS NOT NULL
LIMIT 1
"""


def approved_factor(connection, *, version_id, activity_type, unit, scope):
    """Fetch one published/active factor. Fails closed for missing or draft data.

    Cursor interface uses the common DB-API 2.0 `execute`/`fetchone` protocol.
    Explicit version_id avoids silent factor selection changes.
    """
    version = str(UUID(str(version_id)))
    if scope not in {"Scope 1", "Scope 2", "Scope 3"}:
        raise ValueError("Only inventory Scopes 1, 2, and 3 are accepted")
    if not activity_type or not unit:
        raise ValueError("activity_type and unit must be supplied")
    with connection.cursor() as cur:
        cur.execute(SQL_APPROVED_FACTOR, (version, activity_type, unit, scope))
        row = cur.fetchone()
    if row is None:
        raise LookupError("Approved factor not found for exact version/activity/unit/scope")
    return Factor(*row)
