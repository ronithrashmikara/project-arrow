from collections.abc import Callable, Iterable, Mapping
from typing import Any


def find_peer_group(
    groups: Iterable[Mapping[str, Any]],
    district: str,
    hotel_type: str,
    room_count: int,
):
    for group in groups:
        district_match = (
            group["district"] is None
            or group["district"].casefold() == district.casefold()
        )
        type_match = (
            group["hotel_type"] is None
            or group["hotel_type"].casefold() == hotel_type.casefold()
        )
        min_match = group["min_rooms"] is None or room_count >= group["min_rooms"]
        max_match = group["max_rooms"] is None or room_count <= group["max_rooms"]

        if district_match and type_match and min_match and max_match:
            return group
    return None


class PeerGroupMatcher:
    """Policy logic accepts a narrow active-group reader instead of a database."""

    def __init__(self, read_active_groups: Callable[[], Iterable[Mapping[str, Any]]]):
        self.read_active_groups = read_active_groups

    def match(self, district: str, hotel_type: str, room_count: int):
        return find_peer_group(self.read_active_groups(), district, hotel_type, room_count)
