from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.auth.authentication import auth_mode, validate_access_token
from app.auth.identity import current_user_id
from app.auth.repository import get_user_role

PUBLIC_PATHS = {"/health", "/ready", "/auth/config", "/docs", "/openapi.json", "/redoc", "/docs/oauth2-redirect"}


def denied(status: int, detail: str):
    return JSONResponse({"detail": detail}, status_code=status)


async def enforce_auth(request: Request, call_next):
    path = request.url.path.rstrip("/") or "/"
    if request.method == "OPTIONS" or path in PUBLIC_PATHS:
        return await call_next(request)

    mode = auth_mode()
    if mode == "prototype":
        if path == "/auth/session" or path.startswith("/admin/users"):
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
        assignment = await run_in_threadpool(get_user_role, identity.user_id)
        request.state.identity = identity
        request.state.assignment = assignment
        if path == "/auth/session":
            return await call_next(request)
        if assignment is None:
            return denied(403, "No active Project Arrow role is assigned.")
        if assignment["role"] == "ADMIN":
            if identity.aal != "aal2":
                return denied(403, "Multi-factor authentication is required.")
            return await call_next(request)
        if path == "/ghg/calculate" and request.method == "POST" and assignment["role"] in {"OWNER", "REPRESENTATIVE", "VERIFIER"}:
            return await call_next(request)
        if path in {"/classifier/predict", "/classifier/predict-batch"} and request.method == "POST" and assignment["role"] == "REPRESENTATIVE":
            return await call_next(request)
        return denied(403, "An active administrator role is required.")
    finally:
        current_user_id.reset(marker)
