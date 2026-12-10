from fastapi import APIRouter, HTTPException

from app.peer_groups.repository import (
    create_peer_group,
    get_peer_groups,
    set_peer_group_status,
    update_peer_group,
)
from app.peer_groups.schemas import HotelPeerRequest, PeerGroupCreate, PeerGroupStatus
from app.peer_groups.service import find_peer_group

router = APIRouter(prefix="/peer-groups", tags=["Peer Groups"])


@router.post("")
def add_peer_group(data: PeerGroupCreate):
    return create_peer_group(data)


@router.get("")
def list_peer_groups(include_inactive: bool = False):
    return get_peer_groups(include_inactive)


@router.post("/match")
def match_peer_group(data: HotelPeerRequest):
    group = find_peer_group(get_peer_groups(), data.district, data.hotel_type, data.room_count)
    if group is None:
        raise HTTPException(status_code=404, detail="No matching peer group found")
    return group


@router.put("/{group_id}")
def edit_peer_group(group_id: int, data: PeerGroupCreate):
    group = update_peer_group(group_id, data)
    if group is None:
        raise HTTPException(status_code=404, detail="Peer group not found")
    return group


@router.patch("/{group_id}/status")
def change_peer_group_status(group_id: int, data: PeerGroupStatus):
    group = set_peer_group_status(group_id, data.is_active)
    if group is None:
        raise HTTPException(status_code=404, detail="Peer group not found")
    return group
