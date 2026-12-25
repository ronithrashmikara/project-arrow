from app.auth.shared_assignment import get_shared_assignment
import os
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.auth.authentication import auth_mode, validate_access_token
from app.auth.identity import current_user_id
from app.auth.repository import get_user_role
from app.auth.endpoint_policy import public_request, session_request
from app.auth.session_window import admin_session_valid

def denied(status: int, detail: str):
    return JSONResponse({"detail": detail}, status_code=status)


async def enforce_auth(request: Request, call_next):
    path = request.url.path.rstrip("/") or "/"
    if public_request(request.method, path):
        return await call_next(request)

    mode = auth_mode()
    request.state.arrow_auth_mode = mode
    if mode == "prototype":
        if path == "/auth/session" or (path or "").startswith("/admin/users"):
            return denied(503, "Configure shared Supabase Auth before managing user access.")
        if request.client is None or request.client.host not in {"127.0.0.1", "::1"}:
            return denied(403, "Local prototype access is restricted to loopback.")
        return await call_next(request)
    if mode != "supabase":
        return denied(503, "Authentication mode is not configured.")

    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        return denied(401, "Sign in to continue.")
    try:
        identity = await run_in_threadpool(validate_access_token, token)
    except HTTPException as error:
        return denied(error.status_code, error.detail)

    marker = current_user_id.set(identity.user_id)
    try:
        if os.getenv("ARROW_SHARED_AUTH_ENABLED") == "1":
            assignment = await run_in_threadpool(
                get_shared_assignment
            )
        else:
            assignment = await run_in_threadpool(
                get_user_role, identity.user_id
            )
        request.state.identity = identity
        request.state.assignment = assignment
        if assignment is not None and assignment["role"] == "ADMIN":
            if identity.aal != "aal2":
                return denied(403, "Multi-factor authentication is required.")
            if not admin_session_valid(identity.mfa_verified_at):
                return denied(401, "Administrator MFA session expired; sign out and authenticate again.")
        if session_request(request.method, path):
            return await call_next(request)
        if assignment is None:
            return denied(403, "No active Project Arrow role is assigned.")
        role = assignment["role"]
        return await call_next(request)  # Exact endpoint authorization is a global API dependency.
    finally:
        current_user_id.reset(marker)
