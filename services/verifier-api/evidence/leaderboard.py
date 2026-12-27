"""Deliverable 9: Private leaderboard engine (occupancy & weather normalised).

- view = "verifier": include hotel_name
- view = "owner": pseudonyms only
- Groups < 5 properties are suppressed (privacy)
"""
from __future__ import annotations

from typing import Any

MIN_GROUP_SIZE = 5


def normalise_intensity(
    emissions_kg: float,
    guest_nights: float,
    occupancy: float | None = None,
    weather_factor: float | None = None,
) -> float | None:
    if guest_nights <= 0:
        return None
    base = emissions_kg / guest_nights
    if occupancy is not None and 0 < occupancy <= 1:
        base = base / max(occupancy, 0.1)
    if weather_factor is not None and weather_factor > 0:
        base = base / weather_factor
    return round(base, 3)


def build_leaderboard(entries: list[dict[str, Any]], view: str = "owner") -> dict[str, Any]:
    scored = []
    for e in entries:
        score = normalise_intensity(
            e.get("emissions_kg", 0),
            e.get("guest_nights", 0),
            e.get("occupancy"),
            e.get("weather_factor"),
        )
        item = {
            "property_id": e.get("property_id"),
            "pseudonym": e.get("pseudonym") or f"Property-{str(e.get('property_id'))[:6]}",
            "category": e.get("category"),
            "size_band": e.get("size_band"),
            "normalised_intensity": score,
        }
        if view == "verifier":
            item["hotel_name"] = e.get("hotel_name") or e.get("name")
        scored.append(item)

    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for s in scored:
        if s["normalised_intensity"] is None:
            continue
        key = (str(s.get("category")), str(s.get("size_band")))
        groups.setdefault(key, []).append(s)

    output = {}
    for (cat, band), items in groups.items():
        suppressed = len(items) < MIN_GROUP_SIZE
        items.sort(key=lambda x: x["normalised_intensity"])
        for i, item in enumerate(items, start=1):
            item["rank"] = i
        output[f"{cat}|{band}"] = {
            "category": cat,
            "size_band": band,
            "count": len(items),
            "suppressed": suppressed,
            "entries": [] if suppressed else items,
            "note": f"Hidden: fewer than {MIN_GROUP_SIZE} properties in this group" if suppressed else "",
        }
    return output