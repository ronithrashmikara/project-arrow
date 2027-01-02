"""CI-only real shared DB boundary check; no live Supabase or SMTP calls."""
import os
from app.auth.identity import current_user_id
from app.auth.shared_assignment import get_shared_assignment
from app.common.shared_rls_connection import shared_rls_cursor

if os.environ.get("ARROW_SHARED_DB_NAME") != "arrow_test_shared_pr8":
    raise SystemExit("Dedicated shared-schema CI database required")
if os.environ.get("ARROW_SHARED_DB_HOST") != "127.0.0.1":
    raise SystemExit("Only the isolated loopback CI service is supported")

cases = [
    ("90000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000001"),
    ("90000000-0000-4000-8000-000000000002", "20000000-0000-4000-8000-000000000002"),
    ("90000000-0000-4000-8000-000000000003", None),
    ("10000000-0000-4000-8000-000000000004", None),
    ("90000000-0000-4000-8000-000000000005", None),
    ("90000000-0000-4000-8000-999999999999", None),
]
for subject, property_id in cases:
    token = current_user_id.set(subject)
    try:
        expected = {"role": "REPRESENTATIVE"} if property_id else None
        actual = get_shared_assignment()
        if actual != expected:
            raise AssertionError(f"Shared assignment mismatch for synthetic subject {subject}")
        with shared_rls_cursor() as cur:
            cur.execute("SELECT id::text FROM public.properties ORDER BY id")
            rows = cur.fetchall()
            if rows != ([(property_id,)] if property_id else []):
                raise AssertionError(f"Shared cursor tenant mismatch for {subject}")
        print(f"PASS shared assignment and restricted connection: {subject}")
    finally:
        current_user_id.reset(token)
