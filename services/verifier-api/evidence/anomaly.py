"""Step 3: Anomaly & fraud risk detection using Isolation Forest.

Scores each evidence item for fraud/anomaly risk (0-100) and produces
human-readable explanations for auditors.
"""
from __future__ import annotations
from typing import Any
import math

try:
    from sklearn.ensemble import IsolationForest
except ImportError:
    IsolationForest = None


def _synthetic_features(item: dict[str, Any]) -> list[float]:
    """Extract numeric features from an evidence store item."""
    size = float(item.get("size", 0))
    # Known duplicate / multiple submissions
    dup_count = float(item.get("duplicate_count", 0))
    # Optional metadata if present
    amount = float(item.get("amount", 0))
    days_after = float(item.get("days_after_period", 0))
    return [
        math.log1p(size),
        dup_count,
        math.log1p(max(amount, 0)),
        max(days_after, 0),
    ]


def score_item(item: dict[str, Any], peer_items: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Return risk_score (0-100) and explanation strings for one evidence item."""
    reasons: list[str] = []
    score = 0.0

    # 1) Duplicate bill check
    dup = int(item.get("duplicate_count", 0))
    if dup > 0:
        score += 40
        reasons.append(f"Duplicate hash detected ({dup} other submission(s) share this fingerprint)")

    # 2) Unusually large file / bill amount
    size = int(item.get("size", 0))
    if size > 8 * 1024 * 1024:
        score += 15
        reasons.append(f"Large file size ({size / (1024*1024):.1f} MB) — verify image authenticity")

    amount = float(item.get("amount", 0) or 0)
    if amount > 500_000:
        score += 15
        reasons.append(f"High claimed amount (LKR {amount:,.0f})")

    # 3) Late submission
    days_late = float(item.get("days_after_period", 0) or 0)
    if days_late > 30:
        score += 10
        reasons.append(f"Submitted {days_late:.0f} days after period end")

    # 4) Isolation Forest across peer items (if enough data)
    if IsolationForest is not None and peer_items and len(peer_items) >= 5:
        X = [_synthetic_features(i) for i in peer_items]
        X.append(_synthetic_features(item))
        model = IsolationForest(n_estimators=100, contamination="auto", random_state=42)
        model.fit(X)
        preds = model.predict(X)
        raw = model.decision_function(X)
        if preds[-1] == -1:
            # Outlier relative to peers
            score += 25
            reasons.append("Isolation Forest flagged this as an outlier vs peer submissions")

    score = min(round(score, 1), 100.0)
    level = "high" if score >= 60 else "medium" if score >= 30 else "low"
    if not reasons:
        reasons.append("No anomalies detected")

    return {
        "risk_score": score,
        "risk_level": level,
        "explanations": reasons,
    }


def score_batch(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Score all items together so Isolation Forest can compare peers."""
    return [score_item(item, items) for item in items]