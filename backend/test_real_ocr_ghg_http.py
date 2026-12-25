"""Local real-auth + real-RLS OCR preview HTTP test.

Requires an existing, authorized local representative test account.
No database writes or mocked service responses.
"""

import os
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from app.auth.authentication import supabase_settings
from app.main import app


def main():
    url, key = supabase_settings()

    login = httpx.post(
        f"{url}/auth/v1/token",
        params={"grant_type": "password"},
        headers={"apikey": key},
        json={
            "email": os.environ["ARROW_TEST_EMAIL"],
            "password": os.environ["ARROW_TEST_PASSWORD"],
        },
        timeout=15,
    )

    if login.status_code != 200:
        raise RuntimeError(
            f"Supabase login failed: HTTP {login.status_code}"
        )

    token = login.json()["access_token"]
    path = f"/ghg/ocr-confirmed-preview/{uuid4()}"

    previous_shared = os.environ.get("ARROW_SHARED_AUTH_ENABLED")
    previous_preview = os.environ.get("ARROW_OCR_GHG_PREVIEW_ENABLED")

    try:
        os.environ["ARROW_SHARED_AUTH_ENABLED"] = "1"
        os.environ["ARROW_OCR_GHG_PREVIEW_ENABLED"] = "1"

        with TestClient(app) as client:
            anonymous = client.get(path)
            assert anonymous.status_code == 401, (
                f"Anonymous: {anonymous.status_code}"
            )
            print("PASS: Anonymous access denied (401)")

            authenticated = client.get(
                path,
                headers={"Authorization": f"Bearer {token}"},
            )

            assert authenticated.status_code == 404, (
                f"Expected 404; got {authenticated.status_code}: "
                f"{authenticated.text[:200]}"
            )

            print("PASS: Real JWT and shared authorization accepted")
            print("PASS: Unknown bill hidden by real RLS (404)")

        print("REAL AUTHENTICATED HTTP DATABASE TEST PASS")

    finally:
        for name, previous in (
            ("ARROW_SHARED_AUTH_ENABLED", previous_shared),
            ("ARROW_OCR_GHG_PREVIEW_ENABLED", previous_preview),
        ):
            if previous is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = previous

        token = None


if __name__ == "__main__":
    main()
