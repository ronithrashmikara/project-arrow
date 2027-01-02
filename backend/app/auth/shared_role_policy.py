"""Project Arrow shared-role authorization contract.

Policy draft: only representative-to-representative access is
currently enabled. Privileged mappings require team approval.

Do not replace existing API authorization with this module
until integration and security review are complete.
"""

from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class AccessDecision:
    allowed: bool
    r1_role: str | None
    reason: str


def resolve_r1_access(
    identity: dict | None,
    property_id: str | None,
) -> AccessDecision:
    if not isinstance(identity, dict):
        return AccessDecision(False, None, "Missing identity")

    if property_id is None:
        return AccessDecision(False, None, "Property required")

    try:
        requested = UUID(str(property_id))
        UUID(str(identity["user_id"]))
    except (ValueError, TypeError, KeyError, AttributeError):
        return AccessDecision(False, None, "Invalid identity or property")

    global_role = identity.get("global_role")
    memberships = identity.get("properties")

    if not isinstance(memberships, list):
        return AccessDecision(False, None, "Missing memberships")

    # These privileged mappings require an approved team contract.
    if global_role in ("super_admin", "admin", "auditor"):
        return AccessDecision(
            False, None, "Privileged role mapping not approved"
        )

    if global_role != "representative":
        return AccessDecision(
            False, None, "Global role not mapped to R1"
        )

    for membership in memberships:
        if not isinstance(membership, dict):
            continue

        try:
            assigned_property = UUID(str(membership["property_id"]))
        except (ValueError, TypeError, KeyError, AttributeError):
            continue

        if assigned_property != requested:
            continue

        if membership.get("role") == "representative":
            return AccessDecision(
                True, "REPRESENTATIVE", "Property membership verified"
            )

    return AccessDecision(
        False, None, "No approved membership for this property"
    )
