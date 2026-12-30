from fastapi import APIRouter, HTTPException, Request

from app.auth.authentication import auth_mode
from app.auth.repository import get_all_user_roles, save_user_role, set_user_role_status
from app.auth.schemas import UserRoleCreate, UserRoleStatus
from app.notifications.login import queue_login
from app.common.logger import logger

router = APIRouter(tags=["Access management"])


@router.get("/auth/config")
def get_auth_config():
    return {"mode": auth_mode()}


@router.get("/auth/session")
def get_session(request: Request):
    identity = request.state.identity
    assignment = request.state.assignment
    return {
        "user_id": identity.user_id,
        "aal": identity.aal,
        "role": assignment["role"] if assignment else None,
        "hotel_id": assignment["hotel_id"] if assignment else None,
    }


@router.post("/auth/login-alert")
def login_alert(request: Request):
    if getattr(request.state, "arrow_auth_mode", None) != "supabase":
        raise HTTPException(403, "Verified administrator session required.")
    try:
        return {"status": queue_login(request.state.identity)}
    except Exception:
        # Notification outage must not block the separately authenticated session.
        logger.warning("Login notification could not be queued")
        return {"status": "unavailable"}


@router.get("/admin/users")
def list_users():
    return get_all_user_roles()


@router.post("/admin/users")
def assign_role(data: UserRoleCreate):
    try:
        return save_user_role(data)
    except PermissionError as error:
        raise HTTPException(403, str(error)) from error
    except ValueError as error:
        raise HTTPException(400, str(error)) from error


@router.patch("/admin/users/{role_id}/status")
def change_user_status(role_id: int, data: UserRoleStatus):
    try:
        role = set_user_role_status(role_id, data.is_active)
    except PermissionError as error:
        raise HTTPException(403, str(error)) from error
    if role is None:
        raise HTTPException(404, "Role assignment not found.")
    return role
