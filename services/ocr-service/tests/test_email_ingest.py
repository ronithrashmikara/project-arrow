"""Unit and TestClient tests for Deliverable #5: Email Bill Ingestion."""

import base64
from email.message import EmailMessage
import hashlib
from typing import Optional
from fastapi.testclient import TestClient

from app.api.v1.email_ingest import (
    EMAIL_WEBHOOK_ALLOWED_PROPERTIES_ENV,
    EMAIL_WEBHOOK_KEYS_JSON_ENV,
    EMAIL_WEBHOOK_SECRET_ENV,
    EmailPortalAuthContext,
    EmailWebhookCredential,
    get_email_ingest_repository,
    get_email_portal_auth_context,
    get_email_webhook_credentials,
)
from app.email_ingest import repository as email_repo_module
from app.email_ingest.evidence_store import (
    EmailEvidenceStorageError,
    InMemoryEmailEvidenceStore,
)
from app.email_ingest.repository import InMemoryEmailIngestRepository
from app.main import app

client = TestClient(app)

VALID_PDF = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF"
VALID_PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake-ceb-bill-image"
VALID_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01fake-litro-lpg-receipt"


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _make_portal_auth(user_id: str, properties: list[str]) -> EmailPortalAuthContext:
    return EmailPortalAuthContext(
        user_id=user_id,
        role="representative",
        allowed_property_ids=frozenset(properties),
    )


def _make_eml_bytes(
    *,
    sender: str = "dispatch@ceypetco.gov.lk",
    subject: str = "CEYPETCO Diesel Generator Fuel Slip",
    body: str = "Attached diesel bowser delivery slip.",
    attachments: Optional[list[tuple[str, str, str, bytes]]] = None,
    raw_date: Optional[str] = None,
) -> bytes:
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = "bills@projectarrow.lk"
    msg["Subject"] = subject
    if raw_date is not None:
        msg["Date"] = raw_date
    msg.set_content(body)
    items = attachments if attachments is not None else [("diesel_slip.pdf", "application", "pdf", VALID_PDF)]
    for filename, maintype, subtype, data in items:
        msg.add_attachment(data, maintype=maintype, subtype=subtype, filename=filename)
    return msg.as_bytes()


# ---------------------------------------------------------------------------
# 1. Fail-Closed Auth & Two-Property Scoping
# ---------------------------------------------------------------------------


def test_email_ingest_auth_fails_closed_on_webhook_and_portal_routes(monkeypatch):
    """Unconfigured/unauthenticated webhook & portal requests must fail closed (503 / 401)."""
    monkeypatch.delenv(EMAIL_WEBHOOK_SECRET_ENV, raising=False)
    monkeypatch.delenv(EMAIL_WEBHOOK_KEYS_JSON_ENV, raising=False)
    monkeypatch.delenv(EMAIL_WEBHOOK_ALLOWED_PROPERTIES_ENV, raising=False)

    repo = InMemoryEmailIngestRepository()
    app.dependency_overrides.clear()
    app.dependency_overrides[get_email_ingest_repository] = lambda: repo

    valid_json = {
        "property_id": "prop-hotel-a",
        "sender": "ebill@ceb.lk",
        "subject": "CEB Bill",
        "attachments": [
            {
                "file_name": "ceb.pdf",
                "content_type": "application/pdf",
                "content_base64": _b64(VALID_PDF),
            }
        ],
    }

    try:
        # 1. Webhook secret unset -> 503 on both JSON and .eml intake routes
        assert client.post("/api/v1/ingest/email", json=valid_json).status_code == 503
        assert (
            client.post(
                "/api/v1/ingest/email/eml",
                data={"property_id": "prop-hotel-a"},
                files={"file": ("bill.eml", _make_eml_bytes(), "message/rfc822")},
            ).status_code
            == 503
        )

        # 2. Portal read & evidence routes with NO auth override -> 401
        assert client.get("/api/v1/ingest/email/records").status_code == 401
        assert client.get("/api/v1/ingest/email/records?property_id=prop-hotel-a").status_code == 401
        assert client.get("/api/v1/ingest/email/records/rec-123/evidence").status_code == 401
        assert (
            client.get(
                "/api/v1/ingest/email/records",
                headers={"Authorization": "Bearer "},
            ).status_code
            == 401
        )

        # 3. Configured webhook secret: missing/wrong secret -> 401; missing property_id -> 422; wrong property -> 403
        monkeypatch.setenv(EMAIL_WEBHOOK_SECRET_ENV, "whsec_live_test_991")
        monkeypatch.setenv(EMAIL_WEBHOOK_ALLOWED_PROPERTIES_ENV, "prop-hotel-a")

        assert client.post("/api/v1/ingest/email", json=valid_json).status_code == 401
        assert (
            client.post(
                "/api/v1/ingest/email",
                json=valid_json,
                headers={"X-Webhook-Secret": "wrong-secret"},
            ).status_code
            == 401
        )

        # No hardcoded default property_id allowed when omitted
        no_prop = {k: v for k, v in valid_json.items() if k != "property_id"}
        assert (
            client.post(
                "/api/v1/ingest/email",
                json=no_prop,
                headers={"X-Webhook-Secret": "whsec_live_test_991"},
            ).status_code
            == 422
        )

        # Unauthorized property_id -> 403
        wrong_prop = {**valid_json, "property_id": "prop-hotel-b"}
        assert (
            client.post(
                "/api/v1/ingest/email",
                json=wrong_prop,
                headers={"X-Webhook-Secret": "whsec_live_test_991"},
            ).status_code
            == 403
        )

        # Zero records persisted across all rejected requests
        assert repo.list_records() == []
    finally:
        app.dependency_overrides.clear()


def test_email_ingest_two_property_isolation_including_unfiltered_reads():
    """Property A cannot see Property B's records even without a property_id filter, and evidence fetch is 403."""
    repo = InMemoryEmailIngestRepository()
    webhook_creds = [
        EmailWebhookCredential(
            webhook_id="wh-multi",
            secret="whsec_multi_prop_key",
            allowed_property_ids=frozenset({"prop-hotel-a", "prop-hotel-b"}),
        )
    ]
    auth_a = _make_portal_auth("usr-a", ["prop-hotel-a"])
    auth_b = _make_portal_auth("usr-b", ["prop-hotel-b"])
    active_portal_auth = {"ctx": auth_a}

    app.dependency_overrides[get_email_ingest_repository] = lambda: repo
    app.dependency_overrides[get_email_webhook_credentials] = lambda: webhook_creds
    app.dependency_overrides[get_email_portal_auth_context] = lambda: active_portal_auth["ctx"]

    wh_headers = {"X-Webhook-Secret": "whsec_multi_prop_key"}

    try:
        # Ingest one bill for Property A (Water) and one for Property B (Electricity)
        r_a = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-hotel-a",
                "sender": "ebill@waterboard.lk",
                "subject": "NWSDB Water Supply Monthly e-Bill Oct 2026",
                "body": "Monthly water consumption is 25 m3.",
                "attachments": [
                    {
                        "file_name": "nwsdb_oct_2026.pdf",
                        "content_type": "application/pdf",
                        "content_base64": _b64(VALID_PDF),
                    }
                ],
            },
        )
        assert r_a.status_code == 201
        rec_a = r_a.json()["records"][0]
        assert rec_a["detected_bill_type"] == "water"

        r_b = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-hotel-b",
                "sender": "billing@ceb.lk",
                "subject": "CEB Commercial GP-2 Electricity Bill",
                "body": "Total kWh consumed: 5061 kWh.",
                "attachments": [
                    {
                        "file_name": "ceb_bill.png",
                        "content_type": "image/png",
                        "content_base64": _b64(VALID_PNG),
                    }
                ],
            },
        )
        assert r_b.status_code == 201
        rec_b = r_b.json()["records"][0]
        assert rec_b["detected_bill_type"] == "electricity"

        # User A lists WITHOUT property_id filter -> sees ONLY Property A (never Property B)
        list_a = client.get("/api/v1/ingest/email/records")
        assert list_a.status_code == 200
        rows_a = list_a.json()
        assert len(rows_a) == 1
        assert rows_a[0]["id"] == rec_a["id"]
        assert rows_a[0]["property_id"] == "prop-hotel-a"

        # User A explicitly requesting Property B list or Property B evidence -> 403 Forbidden
        assert client.get("/api/v1/ingest/email/records?property_id=prop-hotel-b").status_code == 403
        assert client.get(f"/api/v1/ingest/email/records/{rec_b['id']}/evidence").status_code == 403

        # User A fetching own Property A evidence -> 200 with exact PDF bytes
        ev_a = client.get(f"/api/v1/ingest/email/records/{rec_a['id']}/evidence")
        assert ev_a.status_code == 200
        assert ev_a.content == VALID_PDF
        assert ev_a.headers["content-type"] == "application/pdf"
        assert ev_a.headers["x-evidence-sha256"] == hashlib.sha256(VALID_PDF).hexdigest()

        # Switch to User B -> unfiltered list sees ONLY Property B, own evidence 200, Property A evidence 403
        active_portal_auth["ctx"] = auth_b
        list_b = client.get("/api/v1/ingest/email/records")
        assert list_b.status_code == 200
        assert [row["id"] for row in list_b.json()] == [rec_b["id"]]
        assert client.get(f"/api/v1/ingest/email/records/{rec_a['id']}/evidence").status_code == 403
        ev_b = client.get(f"/api/v1/ingest/email/records/{rec_b['id']}/evidence")
        assert ev_b.status_code == 200
        assert ev_b.content == VALID_PNG
        assert ev_b.headers["content-type"] == "image/png"
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 2. Evidence Persistence, Duplicate Linkage & Storage Failure Atomicity
# ---------------------------------------------------------------------------


def test_evidence_persistence_duplicate_linkage_and_storage_failure_atomicity():
    """Verify retrievable bytes, duplicate evidence_ref linkage, and atomic rollback on storage error."""

    class FlakyEvidenceStore(InMemoryEmailEvidenceStore):
        def __init__(self) -> None:
            super().__init__()
            self.fail_on_save_call: Optional[int] = None
            self.save_calls = 0

        def save(self, **kwargs) -> str:
            self.save_calls += 1
            if self.fail_on_save_call is not None and self.save_calls == self.fail_on_save_call:
                raise EmailEvidenceStorageError("Simulated object storage outage")
            return super().save(**kwargs)

    flaky_store = FlakyEvidenceStore()
    repo = InMemoryEmailIngestRepository(evidence_store=flaky_store)
    webhook_creds = [
        EmailWebhookCredential(
            webhook_id="wh-yala",
            secret="whsec_yala_secret",
            allowed_property_ids=frozenset({"prop-yala"}),
        )
    ]
    portal_auth = _make_portal_auth("usr-yala", ["prop-yala"])

    app.dependency_overrides[get_email_ingest_repository] = lambda: repo
    app.dependency_overrides[get_email_webhook_credentials] = lambda: webhook_creds
    app.dependency_overrides[get_email_portal_auth_context] = lambda: portal_auth

    wh_headers = {"X-Webhook-Secret": "whsec_yala_secret"}
    lpg_payload = {
        "property_id": "prop-yala",
        "sender": "orders@litrogas.lk",
        "subject": "Litro Gas Commercial LPG Cylinder Invoice",
        "body": "6 x 37.5kg cylinders delivered.",
        "attachments": [
            {
                "file_name": "litro_invoice.jpg",
                "content_type": "image/jpeg",
                "content_base64": _b64(VALID_JPEG),
            }
        ],
    }

    try:
        # 1. Simulate storage failure on save #1 -> HTTP 503, ZERO accepted records, ZERO reserved hashes
        flaky_store.fail_on_save_call = 1
        failed = client.post("/api/v1/ingest/email", headers=wh_headers, json=lpg_payload)
        assert failed.status_code == 503
        assert repo.list_records() == []
        assert client.get("/api/v1/ingest/email/records").json() == []

        # 2. Storage recovers -> retry of the exact same payload succeeds (hash was NOT reserved!)
        flaky_store.fail_on_save_call = None
        first = client.post("/api/v1/ingest/email", headers=wh_headers, json=lpg_payload)
        assert first.status_code == 201
        first_rec = first.json()["records"][0]
        assert first_rec["status"] == "pending_review"
        assert first_rec["detected_bill_type"] == "lpg"
        assert first_rec["evidence_ref"].startswith("evidence://prop-yala/")

        # Retrieve exact original bytes via authenticated portal endpoint
        ev = client.get(f"/api/v1/ingest/email/records/{first_rec['id']}/evidence")
        assert ev.status_code == 200
        assert ev.content == VALID_JPEG
        assert ev.headers["content-type"] == "image/jpeg"
        assert ev.headers["x-evidence-ref"] == first_rec["evidence_ref"]

        # 3. Duplicate submission links to original record AND original evidence_ref
        dup = client.post("/api/v1/ingest/email", headers=wh_headers, json=lpg_payload)
        assert dup.status_code == 201
        dup_body = dup.json()
        assert dup_body["status"] == "duplicate"
        assert dup_body["ingested_count"] == 0
        assert dup_body["duplicate_count"] == 1
        dup_rec = dup_body["records"][0]
        assert dup_rec["is_duplicate"] is True
        assert dup_rec["duplicate_of_id"] == first_rec["id"]
        assert dup_rec["evidence_ref"] == first_rec["evidence_ref"]

        # Original evidence remains retrievable
        ev_after_dup = client.get(f"/api/v1/ingest/email/records/{dup_rec['duplicate_of_id']}/evidence")
        assert ev_after_dup.status_code == 200
        assert ev_after_dup.content == VALID_JPEG

        # 4. Multi-attachment partial failure rolls back Attachment #1's blob and leaves zero partial records
        flaky_store.save_calls = 0
        flaky_store.fail_on_save_call = 2
        multi_fail = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": "Two bills attached",
                "attachments": [
                    {
                        "file_name": "bill1.pdf",
                        "content_type": "application/pdf",
                        "content_base64": _b64(VALID_PDF),
                    },
                    {
                        "file_name": "bill2.png",
                        "content_type": "image/png",
                        "content_base64": _b64(VALID_PNG),
                    },
                ],
            },
        )
        assert multi_fail.status_code == 503
        # Only the earlier LPG record exists; neither bill1 nor bill2 was committed or reserved
        assert len(repo.list_records()) == 1
        assert len(flaky_store._blobs) == 1
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 3. Pre-Decode Bounds, Media Sniffing & Controlled 4xx Validation Errors
# ---------------------------------------------------------------------------


def test_bounds_media_sniffing_and_controlled_4xx_with_zero_partial_records(monkeypatch):
    """Oversized messages (413), too many attachments (422), mismatched media (415), and overlong subject (422)."""
    repo = InMemoryEmailIngestRepository()
    webhook_creds = [
        EmailWebhookCredential(
            webhook_id="wh-bounds",
            secret="whsec_bounds_test",
            allowed_property_ids=frozenset({"prop-yala"}),
        )
    ]
    portal_auth = _make_portal_auth("usr-yala", ["prop-yala"])

    app.dependency_overrides[get_email_ingest_repository] = lambda: repo
    app.dependency_overrides[get_email_webhook_credentials] = lambda: webhook_creds
    app.dependency_overrides[get_email_portal_auth_context] = lambda: portal_auth

    wh_headers = {"X-Webhook-Secret": "whsec_bounds_test"}

    try:
        # 1. Oversized whole message -> 413 Payload Too Large (JSON and .eml)
        monkeypatch.setattr(email_repo_module, "MAX_MESSAGE_BYTES", 512)
        oversized_json = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": "Oversized payload",
                "body": "x" * 1000,
                "attachments": [
                    {
                        "file_name": "bill.pdf",
                        "content_type": "application/pdf",
                        "content_base64": _b64(VALID_PDF),
                    }
                ],
            },
        )
        assert oversized_json.status_code == 413

        oversized_eml = client.post(
            "/api/v1/ingest/email/eml",
            headers=wh_headers,
            data={"property_id": "prop-yala"},
            files={
                "file": (
                    "huge.eml",
                    _make_eml_bytes(body="x" * 1000),
                    "message/rfc822",
                )
            },
        )
        assert oversized_eml.status_code == 413
        monkeypatch.setattr(email_repo_module, "MAX_MESSAGE_BYTES", 20 * 1024 * 1024)

        # 2. Too many attachments -> 422 (JSON and .eml)
        monkeypatch.setattr(email_repo_module, "MAX_ATTACHMENTS", 2)
        too_many_json = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": "Too many attachments",
                "attachments": [
                    {
                        "file_name": f"bill_{i}.pdf",
                        "content_type": "application/pdf",
                        "content_base64": _b64(VALID_PDF + str(i).encode()),
                    }
                    for i in range(3)
                ],
            },
        )
        assert too_many_json.status_code == 422

        too_many_eml = client.post(
            "/api/v1/ingest/email/eml",
            headers=wh_headers,
            data={"property_id": "prop-yala"},
            files={
                "file": (
                    "many.eml",
                    _make_eml_bytes(
                        attachments=[
                            (f"bill_{i}.pdf", "application", "pdf", VALID_PDF + str(i).encode())
                            for i in range(3)
                        ]
                    ),
                    "message/rfc822",
                )
            },
        )
        assert too_many_eml.status_code == 422
        monkeypatch.setattr(email_repo_module, "MAX_ATTACHMENTS", 10)

        # 3. Mismatched actual media bytes vs declared MIME / extension -> 415 Unsupported Media Type
        # 3a. PNG bytes disguised as PDF
        png_as_pdf = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": "Spoofed PDF",
                "attachments": [
                    {
                        "file_name": "spoofed.pdf",
                        "content_type": "application/pdf",
                        "content_base64": _b64(VALID_PNG),
                    }
                ],
            },
        )
        assert png_as_pdf.status_code == 415

        # 3b. Plain HTML bytes disguised as JPEG
        html_as_jpg = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": "Spoofed JPEG",
                "attachments": [
                    {
                        "file_name": "evil.jpg",
                        "content_type": "image/jpeg",
                        "content_base64": _b64(b"<html><script>alert(1)</script></html>"),
                    }
                ],
            },
        )
        assert html_as_jpg.status_code == 415

        # 3c. Unsupported .docx attachment -> 415
        bad_ext = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": "Word doc",
                "attachments": [
                    {
                        "file_name": "notes.docx",
                        "content_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        "content_base64": _b64(b"PK\x03\x04fake-docx"),
                    }
                ],
            },
        )
        assert bad_ext.status_code == 415

        # 4. Overlong Subject (> 500 chars) on JSON and .eml -> controlled 422 (never 500)
        long_subject = "S" * 600
        long_subj_json = client.post(
            "/api/v1/ingest/email",
            headers=wh_headers,
            json={
                "property_id": "prop-yala",
                "sender": "billing@ceb.lk",
                "subject": long_subject,
                "attachments": [
                    {
                        "file_name": "bill.pdf",
                        "content_type": "application/pdf",
                        "content_base64": _b64(VALID_PDF),
                    }
                ],
            },
        )
        assert long_subj_json.status_code == 422

        long_subj_eml = client.post(
            "/api/v1/ingest/email/eml",
            headers=wh_headers,
            data={"property_id": "prop-yala"},
            files={
                "file": (
                    "long_subject.eml",
                    _make_eml_bytes(subject=long_subject),
                    "message/rfc822",
                )
            },
        )
        assert long_subj_eml.status_code == 422

        # 5. Invalid Date header in .eml -> controlled 422 (never 500)
        bad_date_eml = client.post(
            "/api/v1/ingest/email/eml",
            headers=wh_headers,
            data={"property_id": "prop-yala"},
            files={
                "file": (
                    "bad_date.eml",
                    _make_eml_bytes(raw_date="not-a-valid-rfc2822-date"),
                    "message/rfc822",
                )
            },
        )
        assert bad_date_eml.status_code == 422

        # Verify ZERO partial records or reserved hashes remain after all rejected attempts
        assert repo.list_records() == []
        assert client.get("/api/v1/ingest/email/records").json() == []

        # 6. Valid .eml upload succeeds cleanly (201) and evidence is retrievable
        valid_eml = client.post(
            "/api/v1/ingest/email/eml",
            headers=wh_headers,
            data={"property_id": "prop-yala"},
            files={"file": ("fuel_bill.eml", _make_eml_bytes(), "message/rfc822")},
        )
        assert valid_eml.status_code == 201
        eml_rec = valid_eml.json()["records"][0]
        assert eml_rec["detected_bill_type"] == "fuel"
        assert eml_rec["file_hash"] == hashlib.sha256(VALID_PDF).hexdigest()
        ev = client.get(f"/api/v1/ingest/email/records/{eml_rec['id']}/evidence")
        assert ev.status_code == 200
        assert ev.content == VALID_PDF
    finally:
        app.dependency_overrides.clear()
