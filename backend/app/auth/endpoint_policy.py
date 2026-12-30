"""R1 API authorization contract; other modules own their own policies."""
from fastapi import HTTPException, Request

PUBLIC_GET = frozenset({
    "/health", "/ready", "/auth/config", "/docs", "/openapi.json",
    "/redoc", "/docs/oauth2-redirect",
})

# Methods and route templates are explicit. New endpoints require policy review.
# Compare the exact template matched by the router; schema validates IDs.
ADMIN_ROUTES = frozenset({
    ("GET", "/ghg/ocr-confirmed-preview/{bill_id}"),
    ("GET", "/admin/hotels"), ("POST", "/admin/hotels"),
    ("PATCH", "/admin/hotels/{hotel_id}/status"),
    ("PATCH", "/admin/hotels/{hotel_id}/registration-verification"),
    ("GET", "/admin/reminders"), ("GET", "/admin/users"),
    ("POST", "/auth/login-alert"),
    ("POST", "/admin/users"), ("PATCH", "/admin/users/{role_id}/status"),
    ("GET", "/factors"), ("POST", "/factors"),
    ("GET", "/factors/reference-catalog"), ("GET", "/factors/{factor_id}"),
    ("PATCH", "/factors/{factor_id}"), ("PATCH", "/factors/{factor_id}/approve"),
    ("PATCH", "/factors/{factor_id}/deactivate"),
    ("GET", "/peer-groups"), ("POST", "/peer-groups"),
    ("POST", "/peer-groups/match"), ("PUT", "/peer-groups/{group_id}"),
    ("PATCH", "/peer-groups/{group_id}/status"),
    ("GET", "/audit"), ("GET", "/audit/page"), ("GET", "/ops/metrics"),
    ("POST", "/ghg/calculate"), ("POST", "/classifier/predict"),
    ("POST", "/classifier/predict-batch"),
    ("POST", "/classifier/ocr-preview"),
})

SHARED_ROUTES = {
    ("GET", "/ghg/ocr-confirmed-preview/{bill_id}"): frozenset({"REPRESENTATIVE"}),
    ("POST", "/ghg/calculate"): frozenset({"OWNER", "REPRESENTATIVE", "VERIFIER"}),
    ("POST", "/classifier/predict"): frozenset({"REPRESENTATIVE"}),
    ("POST", "/classifier/predict-batch"): frozenset({"REPRESENTATIVE"}),
    ("POST", "/classifier/ocr-preview"): frozenset({"REPRESENTATIVE"}),
}


def public_request(method, path):
    return method == "GET" and path in PUBLIC_GET


def session_request(method, path):
    return (method, path) == ("GET", "/auth/session")


def known_protected_request(method, path):
    return (method, path) in ADMIN_ROUTES


def permits(role, aal, method, path):
    if role == "ADMIN":
        return aal == "aal2" and known_protected_request(method, path)
    return role in SHARED_ROUTES.get((method, path), ())


def enforce_endpoint(request: Request):
    # FastAPI has already dispatched to the route by dependency execution.
    # Compare the declared template, not a user-controlled URL regex.
    path = getattr(request.scope.get("route"), "path", None)
    method = request.method
    if public_request(method, path):
        return
    mode = getattr(request.state, "arrow_auth_mode", None)
    if mode == "prototype" and known_protected_request(method, path):
        return
    if mode == "supabase":
        identity = getattr(request.state, "identity", None)
        if identity is not None and session_request(method, path):
            return
        assignment = getattr(request.state, "assignment", None)
        if identity is not None and assignment is not None:
            if permits(assignment["role"], identity.aal, method, path):
                return
    raise HTTPException(403, "This role is not authorized for the requested endpoint.")
