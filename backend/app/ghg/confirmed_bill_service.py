"""Read-only confirmed OCR electricity GHG simulation.

Requires an already authenticated, restricted PostgreSQL session.
Local integration only; not authorized for official reporting.
"""

from decimal import Decimal
from uuid import UUID


def preview_confirmed_electricity(cur, bill_id):
    bill_id = str(UUID(str(bill_id)))

    # Reject administrator / bypass-RLS connections.
    cur.execute("""
        SELECT current_user, rolsuper, rolbypassrls
        FROM pg_roles
        WHERE rolname = current_user
    """)
    role, superuser, bypass = cur.fetchone()

    if (
        role != "arrow_local_rls_reader"
        or superuser
        or bypass
    ):
        raise PermissionError("Restricted database role required")

    cur.execute("""
        SELECT current_setting('app.current_user_id', true)
    """)
    identity = cur.fetchone()[0]

    if not identity:
        raise PermissionError("Authenticated identity required")

    UUID(identity)

    cur.execute("""
        SELECT
            b.units_kwh,
            ef.kg_co2e_per_unit,
            ef.id,
            fv.version_number,
            ef.source
        FROM public.confirmed_utility_bills b
        JOIN public.ocr_drafts d
          ON d.id = b.draft_id
         AND d.document_id = b.document_id
         AND d.property_uuid = b.property_uuid
         AND d.submission_id = b.submission_id
        JOIN public.monthly_submissions s
          ON s.id = b.submission_id
         AND s.property_id = b.property_uuid
        JOIN public.emission_factors ef
          ON ef.activity_type = 'grid_electricity'
         AND ef.unit = 'kWh'
         AND ef.scope = 'Scope 2'
        JOIN public.factor_versions fv
          ON fv.id = ef.version_id
        WHERE b.id = %s::uuid
          AND EXISTS (
              SELECT 1
              FROM public.users u
              JOIN public.property_users pu ON pu.user_id = u.id
              WHERE u.auth_user_id =
                    NULLIF(current_setting('app.current_user_id', true), '')::uuid
                AND u.is_active = TRUE
                AND u.role = 'representative'
                AND pu.role = 'representative'
                AND pu.property_id = b.property_uuid
          )

          AND b.property_uuid IS NOT NULL
          AND b.submission_id IS NOT NULL
          AND b.document_type = 'electricity_bill'
          AND d.status = 'confirmed'
          AND fv.is_active = TRUE
          AND fv.published_at IS NOT NULL
        ORDER BY fv.version_number DESC
        LIMIT 2
    """, (bill_id,))

    rows = cur.fetchall()

    if not rows:
        raise LookupError("No accessible confirmed bill or factor")

    quantity, factor, factor_id, version, source = rows[0]

    if len(rows) > 1 and rows[1][3] == version:
        raise LookupError("Ambiguous emission factor")

    if quantity is None:
        raise ValueError("Confirmed electricity quantity missing")

    quantity = Decimal(str(quantity))
    factor = Decimal(str(factor))

    if (
        not quantity.is_finite()
        or not factor.is_finite()
        or quantity < 0
        or factor < 0
    ):
        raise ValueError("Invalid quantity or emission factor")

    return {
        "status": "SIMULATION_ONLY",
        "bill_id": bill_id,
        "activity_type": "grid_electricity",
        "quantity_kwh": str(quantity),
        "factor_value": str(factor),
        "factor_id": str(factor_id),
        "factor_version": version,
        "source": source,
        "emissions_kg_co2e": str(quantity * factor),
        "official_reporting_allowed": False,
    }
