"""Unit and TestClient tests for Deliverable #5: Email Bill Ingestion."""

import base64
from email.message import EmailMessage
import hashlib
from fastapi.testclient import TestClient

from app.email_ingest.repository import email_ingest_store
from app.main import app

client = TestClient(app)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def test_ingest_email_json_queues_pending_review_with_sha256_and_bill_type():
    email_ingest_store.clear()

    pdf_bytes = b"%PDF-1.4 fake NWSDB water e-bill bytes for testing"
    png_bytes = b"\x89PNG\r\n\x1a\nfake-ceb-bill-image"
    expected_pdf_hash = hashlib.sha256(pdf_bytes).hexdigest()
    expected_png_hash = hashlib.sha256(png_bytes).hexdigest()

    # 1. NWSDB Water e-Bill
    r_water = client.post(
        "/api/v1/ingest/email",
        json={
            "property_id": "prop-yala",
            "sender": "ebill@waterboard.lk",
            "subject": "NWSDB Water Supply Monthly e-Bill Oct 2026",
            "body": "Your monthly water consumption is 25 m3.",
            "received_at": "2026-10-31T08:15:00Z",
            "attachments": [
                {
                    "file_name": "nwsdb_oct_2026.pdf",
                    "content_type": "application/pdf",
                    "content_base64": _b64(pdf_bytes),
                }
            ],
        },
    )
    assert r_water.status_code == 201
    w_body = r_water.json()
    assert w_body["status"] == "pending_review"
    assert w_body["requires_human_confirmation"] is True
    assert w_body["ingested_count"] == 1
    assert w_body["duplicate_count"] == 0
    assert len(w_body["records"]) == 1
    assert w_body["records"][0]["file_hash"] == expected_pdf_hash
    assert w_body["records"][0]["detected_bill_type"] == "water"
    assert w_body["records"][0]["status"] == "pending_review"

    # 2. CEB Electricity e-Bill
    r_elec = client.post(
        "/api/v1/ingest/email",
        json={
            "property_id": "prop-yala",
            "sender": "billing@ceb.lk",
            "subject": "CEB Commercial GP-2 Electricity Bill",
            "body": "Total kWh consumed: 5061 kWh.",
            "attachments": [
                {
                    "file_name": "ceb_bill.png",
                    "content_type": "image/png",
                    "content_base64": _b64(png_bytes),
                }
            ],
        },
    )
    assert r_elec.status_code == 201
    e_body = r_elec.json()
    assert e_body["records"][0]["file_hash"] == expected_png_hash
    assert e_body["records"][0]["detected_bill_type"] == "electricity"


def test_ingest_email_duplicate_detection_and_records_filtering():
    email_ingest_store.clear()

    lpg_bytes = b"\xff\xd8\xff\xe0fake-litro-lpg-receipt-jpeg"
    payload = {
        "property_id": "prop-yala",
        "sender": "orders@litrogas.lk",
        "subject": "Litro Gas Commercial LPG Cylinder Invoice",
        "body": "6 x 37.5kg cylinders delivered.",
        "attachments": [
            {
                "file_name": "litro_invoice.jpg",
                "content_type": "image/jpeg",
                "content_base64": _b64(lpg_bytes),
            }
        ],
    }

    first = client.post("/api/v1/ingest/email", json=payload)
    assert first.status_code == 201
    first_id = first.json()["records"][0]["id"]
    assert first.json()["records"][0]["detected_bill_type"] == "lpg"

    # Same attachment for same property -> flagged as duplicate, not double-queued
    dup = client.post("/api/v1/ingest/email", json=payload)
    assert dup.status_code == 201
    dup_body = dup.json()
    assert dup_body["status"] == "duplicate"
    assert dup_body["ingested_count"] == 0
    assert dup_body["duplicate_count"] == 1
    assert dup_body["records"][0]["is_duplicate"] is True
    assert dup_body["records"][0]["duplicate_of_id"] == first_id

    # Same attachment for a DIFFERENT property -> allowed cleanly
    other_prop = {**payload, "property_id": "prop-galle"}
    r_other = client.post("/api/v1/ingest/email", json=other_prop)
    assert r_other.status_code == 201
    assert r_other.json()["ingested_count"] == 1

    # GET /records with filters
    all_yala = client.get("/api/v1/ingest/email/records?property_id=prop-yala&status=pending_review")
    assert all_yala.status_code == 200
    assert len(all_yala.json()) == 1
    assert all_yala.json()[0]["id"] == first_id

    all_records = client.get("/api/v1/ingest/email/records")
    assert all_records.status_code == 200
    assert len(all_records.json()) == 2


def test_ingest_email_rejects_unsupported_attachments_and_supports_eml_upload():
    email_ingest_store.clear()

    # Unsupported .docx attachment -> 422
    bad_ext = client.post(
        "/api/v1/ingest/email",
        json={
            "property_id": "prop-yala",
            "sender": "billing@ceb.lk",
            "subject": "CEB Bill",
            "attachments": [
                {
                    "file_name": "bill_notes.docx",
                    "content_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "content_base64": _b64(b"not-an-image"),
                }
            ],
        },
    )
    assert bad_ext.status_code == 422

    # Valid raw .eml file upload -> 201
    msg = EmailMessage()
    msg["From"] = "dispatch@ceypetco.gov.lk"
    msg["To"] = "bills@projectarrow.lk"
    msg["Subject"] = "CEYPETCO Diesel Generator Fuel Slip"
    msg.set_content("Attached diesel bowser delivery slip.")
    fuel_pdf = b"%PDF-1.4 diesel bowser receipt bytes"
    msg.add_attachment(
        fuel_pdf,
        maintype="application",
        subtype="pdf",
        filename="diesel_slip.pdf",
    )

    eml_res = client.post(
        "/api/v1/ingest/email/eml",
        data={"property_id": "prop-yala"},
        files={"file": ("fuel_bill.eml", msg.as_bytes(), "message/rfc822")},
    )
    assert eml_res.status_code == 201
    eml_body = eml_res.json()
    assert eml_body["status"] == "pending_review"
    assert eml_body["ingested_count"] == 1
    assert eml_body["records"][0]["detected_bill_type"] == "fuel"
    assert eml_body["records"][0]["file_hash"] == hashlib.sha256(fuel_pdf).hexdigest()
