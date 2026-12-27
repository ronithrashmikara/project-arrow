"""Optional PostgreSQL integration (read-only)."""
from __future__ import annotations
import os
from typing import Any

DATABASE_URL = os.getenv("DATABASE_URL", "")


def db_available() -> bool:
    return bool(DATABASE_URL)


def fetch_leaderboard_entries() -> list[dict[str, Any]]:
    if not DATABASE_URL:
        return []
    from sqlalchemy import create_engine, text
    engine = create_engine(DATABASE_URL, pool_pre_ping=True)
    with engine.connect() as conn:
        rows = conn.execute(text("""
            SELECT p.id::text AS property_id,
                   p.name AS hotel_name,
                   p.sltda_category AS category,
                   COALESCE(p.size_band, 'Unknown') AS size_band,
                   COALESCE(r.total_kg_co2e, 0) AS emissions_kg,
                   COALESCE(ms.guest_nights, 0) AS guest_nights
            FROM properties p
            JOIN monthly_submissions ms ON ms.property_id = p.id
            JOIN emission_results r ON r.submission_id = ms.id
            WHERE ms.status IN ('verified', 'locked')
        """)).mappings().all()
    return [dict(r) for r in rows]