import base64
import json
import os
from dataclasses import dataclass
from urllib.parse import urlparse
from uuid import UUID

import httpx
from fastapi import HTTPException


@dataclass(frozen=True)
class Identity:
    user_id: str
    aal: str
    mfa_verified_at: int | None = None


def auth_mode():
    return os.getenv("ARROW_AUTH_MODE", "").strip().lower()


def supabase_settings():
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_ANON_KEY", "")
    parsed = urlparse(url)
    if not key or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise HTTPException(503, "Shared Supabase Auth is not configured.")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}):
        raise HTTPException(503, "Supabase Auth URL must use HTTPS.")
    return url, key


def validate_access_token(token: str) -> Identity:
    url, key = supabase_settings()
    # Supabase Auth must accept the token before any decoded claim is used.
    try:
        result = httpx.get(
            f"{url}/auth/v1/user",
            headers={"apikey": key, "Authorization": f"Bearer {token}"},
            timeout=8,
            follow_redirects=False,
        )
    except httpx.HTTPError as error:
        raise HTTPException(503, "Authentication service unavailable.") from error
    if result.status_code in {400, 401, 403}:
        raise HTTPException(401, "Invalid or expired access token.")
    if result.status_code != 200:
        raise HTTPException(503, "Authentication service unavailable.")

    try:
        encoded = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
        user_id = str(UUID(result.json()["id"]))
        if str(UUID(claims["sub"])) != user_id or claims.get("role") != "authenticated":
            raise ValueError("Unexpected token identity")
        aal = "aal2" if claims.get("aal") == "aal2" else "aal1"
        from app.auth.session_window import latest_mfa_timestamp
        mfa_verified_at = latest_mfa_timestamp(claims.get("amr")) if aal == "aal2" else None
    except (ValueError, TypeError, KeyError, IndexError, AttributeError) as error:
        raise HTTPException(401, "Invalid user access token.") from error
    return Identity(user_id, aal, mfa_verified_at)
