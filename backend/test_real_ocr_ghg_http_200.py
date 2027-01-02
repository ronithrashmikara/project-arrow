"""Local-only real HTTP 200/404 OCR GHG integration.

Uses real Supabase authentication and PostgreSQL RLS.
Temporary synthetic evidence is deleted in finally.
Not an OCR approval or official emissions verification test.
"""

import os
from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

import httpx
import psycopg2
from fastapi.testclient import TestClient

from app.auth.authentication import supabase_settings, validate_access_token
from app.main import app

DB = "arrow_test_shared_schema_nadeera"
HOST = "127.0.0.1"

if os.getenv("DB_USER") != "postgres":
    raise SystemExit("STOP: Expected local database administrator")

if not os.getenv("ARROW_APP_DB_PASSWORD"):
    raise SystemExit("STOP: Restricted DB password missing")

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
    raise SystemExit(f"Supabase login failed: HTTP {login.status_code}")

token = login.json()["access_token"]
identity = validate_access_token(token)
print("PASS: Real Supabase JWT verified")

conn = psycopg2.connect(
    host=HOST,
    port=5432,
    dbname=DB,
    user="postgres",
    password=os.environ["DB_PASSWORD"],
)

property_b = str(uuid4())
submission_a = str(uuid4())
submission_b = str(uuid4())
draft_a = str(uuid4())
draft_b = str(uuid4())
bill_a = str(uuid4())
bill_b = str(uuid4())
tag = uuid4().hex[:16]
document_a = "R1-TEST-A-" + tag
document_b = "R1-TEST-B-" + tag

seeded = False
old_shared = os.environ.get("ARROW_SHARED_AUTH_ENABLED")
old_preview = os.environ.get("ARROW_OCR_GHG_PREVIEW_ENABLED")

try:
    with conn.cursor() as cur:
        cur.execute("""
            SELECT current_database(), host(inet_server_addr())
        """)
        database, address = cur.fetchone()

        configured = conn.get_dsn_parameters()
        if (
            database != DB
            or configured.get("host") != "127.0.0.1"
            or configured.get("port") != "5432"
            or address not in (
                "127.0.0.1", "::1", "::ffff:127.0.0.1", None
            )
        ):
            raise RuntimeError("STOP: Not the expected local test DB")

        cur.execute("""
            SELECT u.id, pu.property_id
            FROM public.users u
            JOIN public.property_users pu
              ON pu.user_id = u.id
            WHERE u.auth_user_id = %s::uuid
              AND u.is_active = TRUE
              AND u.role = 'representative'
              AND pu.role = 'representative'
        """, (identity.user_id,))

        assigned = cur.fetchall()
        if len(assigned) != 1:
            raise RuntimeError(
                "STOP: Expected exactly one approved local test property"
            )

        property_a = str(assigned[0][1])

        cur.execute("""
            INSERT INTO public.properties
                (id, name, pseudonym)
            VALUES (%s::uuid, %s, %s)
        """, (
            property_b,
            "Synthetic Other Property",
            "R1-OTHER-" + tag,
        ))

        for submission_id, property_id in (
            (submission_a, property_a),
            (submission_b, property_b),
        ):
            cur.execute("""
                INSERT INTO public.monthly_submissions
                    (id, property_id, period)
                VALUES (%s::uuid, %s::uuid, %s::date)
            """, (submission_id, property_id, "2026-11-01"))

        for draft_id, doc_id, property_id, submission_id in (
            (draft_a, document_a, property_a, submission_a),
            (draft_b, document_b, property_b, submission_b),
        ):
            cur.execute("""
                INSERT INTO public.ocr_drafts
                    (id, document_id, document_type,
                     status, property_uuid, submission_id, fields)
                VALUES
                    (%s::uuid, %s, 'electricity_bill',
                     'confirmed', %s::uuid, %s::uuid,
                     '{}'::jsonb)
            """, (draft_id, doc_id, property_id, submission_id))

        for bill_id, draft_id, doc_id, property_id, submission_id in (
            (bill_a, draft_a, document_a, property_a, submission_a),
            (bill_b, draft_b, document_b, property_b, submission_b),
        ):
            cur.execute("""
                INSERT INTO public.confirmed_utility_bills
                    (id, draft_id, document_id, document_type,
                     confirmed_by, confirmed_at,
                     property_uuid, submission_id, units_kwh)
                VALUES
                    (%s::uuid, %s::uuid, %s, 'electricity_bill',
                     'LOCAL_SYNTHETIC_TEST', %s,
                     %s::uuid, %s::uuid, 125.5)
            """, (
                bill_id, draft_id, doc_id,
                datetime.now(timezone.utc),
                property_id, submission_id,
            ))

    conn.commit()
    seeded = True
    print("PASS: Synthetic local OCR fixtures created")

    os.environ["ARROW_SHARED_AUTH_ENABLED"] = "1"
    os.environ["ARROW_OCR_GHG_PREVIEW_ENABLED"] = "1"

    headers = {"Authorization": f"Bearer {token}"}

    with TestClient(app) as client:
        own = client.get(
            f"/ghg/ocr-confirmed-preview/{bill_a}",
            headers=headers,
        )
        print("Own confirmed bill HTTP:", own.status_code)

        if own.status_code != 200:
            raise AssertionError(
                "Own bill should return 200: " + own.text[:250]
            )

        data = own.json()
        assert data["status"] == "SIMULATION_ONLY"
        assert data["official_reporting_allowed"] is False
        assert Decimal(data["emissions_kg_co2e"]) == Decimal("72.79")
        print("PASS: Own bill HTTP 200, emissions 72.79 kg CO2e")

        other = client.get(
            f"/ghg/ocr-confirmed-preview/{bill_b}",
            headers=headers,
        )
        print("Other property HTTP:", other.status_code)
        assert other.status_code == 404
        print("PASS: Other property's bill hidden (404)")

        unknown = client.get(
            f"/ghg/ocr-confirmed-preview/{uuid4()}",
            headers=headers,
        )
        print("Unknown bill HTTP:", unknown.status_code)
        assert unknown.status_code == 404
        print("PASS: Unknown bill hidden (404)")

    print("REAL OCR GHG HTTP 200/404 INTEGRATION PASS")

finally:
    for name, previous in (
        ("ARROW_SHARED_AUTH_ENABLED", old_shared),
        ("ARROW_OCR_GHG_PREVIEW_ENABLED", old_preview),
    ):
        if previous is None:
            os.environ.pop(name, None)
        else:
            os.environ[name] = previous

    try:
        conn.rollback()

        if seeded:
            with conn.cursor() as cur:
                cur.execute("""
                    DELETE FROM public.confirmed_utility_bills
                    WHERE id IN (%s::uuid, %s::uuid)
                """, (bill_a, bill_b))
                cur.execute("""
                    DELETE FROM public.ocr_drafts
                    WHERE id IN (%s::uuid, %s::uuid)
                """, (draft_a, draft_b))
                cur.execute("""
                    DELETE FROM public.monthly_submissions
                    WHERE id IN (%s::uuid, %s::uuid)
                """, (submission_a, submission_b))
                cur.execute("""
                    DELETE FROM public.properties
                    WHERE id = %s::uuid
                """, (property_b,))
            conn.commit()
            print("CLEANUP PASS: Synthetic evidence deleted")
        else:
            print("ROLLBACK: Fixture transaction not committed")
    except Exception:
        conn.rollback()
        print("CLEANUP FAILED: Inspect synthetic fixture IDs locally")
        raise
    finally:
        conn.close()
        token = None


if __name__ == "__main__":
    pass
