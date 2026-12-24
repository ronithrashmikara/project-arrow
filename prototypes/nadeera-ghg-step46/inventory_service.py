"""Read-only calculation orchestration: one confirmed activity = one count.

Caller must select a specific property, month and approved revision and
retrieve eligible confirmed activities AFTER enforcing database access control.
This adapter cannot guarantee source receipt grouping or approval on its own.
"""
from dataclasses import dataclass
from decimal import Decimal
from carbon_engine import Activity, monthly_totals
from factor_repository import approved_factor


@dataclass(frozen=True)
class ConfirmedLine:
    activity_id: str
    receipt_group_key: str  # for provenance only; two different lines may share one receipt
    activity_type: str
    quantity: Decimal
    input_unit: str
    factor_unit: str
    scope: str
    cylinder_kg: Decimal | None = None


def calculate_confirmed_inventory(connection, *, factor_version_id,
                                  lines, guest_nights):
    """Calculates but DOES NOT insert, update, publish or verify records."""
    seen = set()
    items = []
    for line in lines:
        if not line.activity_id or line.activity_id in seen:
            raise ValueError("Missing or duplicate confirmed activity ID")
        seen.add(line.activity_id)
        factor = approved_factor(connection,
                                 version_id=factor_version_id,
                                 activity_type=line.activity_type,
                                 unit=line.factor_unit,
                                 scope=line.scope)
        items.append((Activity(line.activity_type, line.quantity,
                               line.input_unit, line.scope), factor,
                      line.cylinder_kg))
    return monthly_totals(items, guest_nights)
