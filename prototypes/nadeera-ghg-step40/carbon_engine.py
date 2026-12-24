"""Project Arrow: deterministic prototype for validated monthly carbon math.

No official factors are bundled. Factor values must come from an approved,
versioned source. No database writes or approvals happen in this module.
"""
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Iterable


@dataclass(frozen=True)
class Factor:
    activity_type: str
    scope: str
    unit: str
    kg_co2e_per_unit: Decimal
    version_id: str


@dataclass(frozen=True)
class Activity:
    activity_type: str
    quantity: Decimal
    unit: str
    # The caller must pass an approved, context-appropriate scope.
    scope: str


def dec(value) -> Decimal:
    if isinstance(value, bool):
        raise ValueError('Boolean is not a valid quantity')
    try:
        x = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError(f'Invalid number: {value!r}') from None
    if not x.is_finite() or x < 0:
        raise ValueError('Value must be finite and nonnegative')
    return x


def normalize(quantity, input_unit: str, factor_unit: str, *, cylinder_kg=None) -> Decimal:
    q = dec(quantity)
    if input_unit == factor_unit:
        return q
    conversions = {
        ('MWh', 'kWh'): Decimal('1000'),
        ('kWh', 'MWh'): Decimal('0.001'),
        ('L', 'm3'): Decimal('0.001'),
        ('m3', 'L'): Decimal('1000'),
        ('tonnes', 'kg'): Decimal('1000'),
        ('kg', 'tonnes'): Decimal('0.001'),
    }
    if input_unit == 'cylinders' and factor_unit == 'kg':
        if cylinder_kg is None or dec(cylinder_kg) <= 0:
            raise ValueError('Positive cylinder_kg is required')
        return q * dec(cylinder_kg)
    pair = (input_unit, factor_unit)
    if pair not in conversions:
        raise ValueError(f'Unsupported conversion: {input_unit} to {factor_unit}')
    return q * conversions[pair]


def calculate_line(activity: Activity, factor: Factor, *, cylinder_kg=None) -> Decimal:
    if activity.activity_type != factor.activity_type:
        raise ValueError('Activity type does not match factor')
    if activity.scope != factor.scope:
        raise ValueError('Scope does not match factor')
    if factor.scope not in {'Scope 1', 'Scope 2', 'Scope 3'}:
        raise ValueError('Unsupported scope for inventory total')
    converted = normalize(activity.quantity, activity.unit, factor.unit, cylinder_kg=cylinder_kg)
    return converted * dec(factor.kg_co2e_per_unit)


def monthly_totals(lines: Iterable[tuple[Activity, Factor, object]], guest_nights) -> dict:
    """lines: iterable of (Activity, Factor, cylinder_kg or None).

    Caller MUST supply unique, confirmed activities from one approved revision.
    This function deliberately does not deduplicate receipts or approve records.
    """
    totals = {'Scope 1': Decimal(0), 'Scope 2': Decimal(0), 'Scope 3': Decimal(0)}
    versions = set()
    for activity, factor, cylinder_kg in lines:
        totals[factor.scope] += calculate_line(activity, factor, cylinder_kg=cylinder_kg)
        versions.add(factor.version_id)
    if len(versions) > 1:
        raise ValueError('Mixed factor versions require explicit policy; blocked')
    guest_nights = dec(guest_nights)
    total = sum(totals.values(), Decimal(0))
    return {
        'scope1_kg': totals['Scope 1'],
        'scope2_kg': totals['Scope 2'],
        'scope3_kg': totals['Scope 3'],
        'total_kg': total,
        'kg_per_guest_night': total / guest_nights if guest_nights != 0 else None,
        'factor_version_id': next(iter(versions), None),
    }
