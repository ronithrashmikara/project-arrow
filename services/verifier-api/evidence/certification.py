"""Deliverable 8: Arrow Green Certification — Platinum / Gold / Bronze.

Rule-based evaluation matching the Badges.jsx criteria (draft — confirm with client).
"""
from __future__ import annotations

from typing import Any


def evaluate_certification(
    data_completeness: float = 0.0,          # 0.0 – 1.0
    peer_rank_percentile: float | None = None,  # e.g. 0.95 = better than 95% of peer group
    unresolved_flags: int = 0,
    resolved_anomalies: int = 0,
    months_complete: int = 0,                # consecutive months meeting completeness
    verified_backed_ratio: float = 0.0,      # 0.0 – 1.0
    third_party_audit_passed: bool = False,
    on_time_submissions: bool = False,
) -> dict[str, Any]:
    """Return the highest tier the property qualifies for."""

    reasons: list[str] = []

    def platinum() -> bool:
        return (
            data_completeness >= 1.0
            and months_complete >= 12
            and peer_rank_percentile is not None
            and peer_rank_percentile >= 0.97   # top ~3 in peer group
            and unresolved_flags == 0
            and resolved_anomalies == 0
            and verified_backed_ratio >= 1.0
            and third_party_audit_passed
        )

    def gold() -> bool:
        return (
            data_completeness >= 1.0
            and months_complete >= 6
            and peer_rank_percentile is not None
            and peer_rank_percentile >= 0.80   # better than 80% of peer group
            and unresolved_flags == 0
            and resolved_anomalies <= 1
            and verified_backed_ratio >= 0.90
        )

    def bronze() -> bool:
        return (
            data_completeness >= 0.90
            and on_time_submissions
            and resolved_anomalies <= 3
        )

    if platinum():
        tier, label = "platinum", "Arrow Green — Platinum"
        reasons.append("Meets all Platinum criteria")
    elif gold():
        tier, label = "gold", "Arrow Green — Gold"
        reasons.append("Meets all Gold criteria")
    elif bronze():
        tier, label = "bronze", "Arrow Green — Bronze"
        reasons.append("Meets all Bronze criteria")
    else:
        tier, label = None, "Not certified"
        if data_completeness < 0.90:
            reasons.append("Data completeness below 90%")
        if not on_time_submissions:
            reasons.append("Monthly submissions not on time")
        if resolved_anomalies > 3:
            reasons.append(f"Too many resolved anomalies ({resolved_anomalies})")
        if not reasons:
            reasons.append("Does not meet the minimum Bronze criteria")

    return {
        "tier": tier,
        "label": label,
        "inputs": {
            "data_completeness": data_completeness,
            "peer_rank_percentile": peer_rank_percentile,
            "unresolved_flags": unresolved_flags,
            "resolved_anomalies": resolved_anomalies,
            "months_complete": months_complete,
            "verified_backed_ratio": verified_backed_ratio,
            "third_party_audit_passed": third_party_audit_passed,
            "on_time_submissions": on_time_submissions,
        },
        "reasons": reasons,
    }