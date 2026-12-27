import os
import uuid
from datetime import datetime, timezone
from evidence.anchoring import anchor_root
from evidence.certification import evaluate_certification
from evidence.leaderboard import build_leaderboard
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from evidence.db_sync import db_available, fetch_leaderboard_entries

from evidence import sha256_bytes
from evidence.anomaly import score_batch, score_item
from evidence.hashing import difference_hash, is_near_duplicate
from evidence.signing import sign_statement, verify_statement
from evidence.store import EvidenceStore

MAX_BYTES = 15 * 1024 * 1024  # 15 MB per upload

app = FastAPI(title="Project Arrow – Verifier API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

store = EvidenceStore(os.path.join(os.path.dirname(__file__), "data", "evidence_store.json"))


async def read_upload(file: UploadFile) -> bytes:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The file is empty.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large (max 15 MB).")
    return data


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/fingerprint")
async def fingerprint(file: UploadFile = File(...)):
    data = await read_upload(file)
    return {"filename": file.filename, "sha256": sha256_bytes(data), "size": len(data)}


@app.post("/evidence/register")
async def register(file: UploadFile = File(...), submission_id: str = Form(None)):
    data = await read_upload(file)
    return store.register(file.filename, data, submission_id)


@app.get("/evidence/pending")
def pending():
    return store.list_pending()


@app.delete("/evidence/pending/{sha256}")
def delete_pending(sha256: str):
    if not store.delete_pending(sha256):
        raise HTTPException(
            status_code=404,
            detail="Not found among pending items (sealed items cannot be removed).",
        )
    return {"deleted": sha256}


@app.post("/batches/seal")
def seal():
    try:
        return store.seal()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/batches")
def batches():
    return store.list_batches()


@app.post("/evidence/verify")
async def verify(file: UploadFile = File(...)):
    data = await read_upload(file)
    return store.verify(file.filename, data)


@app.post("/evidence/check-duplicate")
async def check_duplicate(file: UploadFile = File(...)):
    """Deliverable 3: check if an uploaded bill image is an exact or near duplicate."""
    data = await read_upload(file)
    sha = sha256_bytes(data)
    phash = difference_hash(data)
    db_pending = store.list_pending()

    exact = [i for i in db_pending if i["sha256"] == sha]
    near = [i for i in db_pending if is_near_duplicate(phash, i.get("phash"))]

    return {
        "filename": file.filename,
        "sha256": sha,
        "phash": phash,
        "exact_duplicates": len(exact),
        "near_duplicates": len(near),
        "is_duplicate": bool(exact or near),
    }


@app.get("/queue")
def risk_sorted_queue():
    """Deliverable 1: risk-sorted verification queue."""
    pending = store.list_pending()
    scored = score_batch(pending)
    enriched = []
    for item, risk in zip(pending, scored):
        merged = dict(item)
        merged.update(risk)
        enriched.append(merged)
    enriched.sort(key=lambda x: x.get("risk_score", 0), reverse=True)
    return {"count": len(enriched), "items": enriched}


@app.post("/risk/score")
def risk_score(payload: dict):
    """Score a single evidence item (manual/test use)."""
    return score_item(payload)


# ---------- Deliverable 6: Digitally signed verification statements ----------

@app.post("/statements/sign")
def create_signed_statement(payload: dict):
    """Sign a verification statement and store it."""
    statement = dict(payload)
    statement.setdefault("issued_at", datetime.now(timezone.utc).isoformat())
    signed = sign_statement(statement)
    sid = str(uuid.uuid4())
    store.add_signed_statement(sid, signed)
    return {"id": sid, **signed}


@app.get("/statements")
def list_statements():
    return store.list_signed_statements()


@app.get("/statements/{statement_id}")
def get_statement(statement_id: str):
    s = store.get_signed_statement(statement_id)
    if not s:
        raise HTTPException(status_code=404, detail="Statement not found")
    return s


@app.post("/statements/verify")
def verify_signed_statement(payload: dict):
    return {"valid": verify_statement(payload)}


# ---------- Deliverable 7: Public proof verification (QR target) ----------

@app.get("/public/proof/{statement_id}")
def public_proof(statement_id: str):
    """Public endpoint (no auth) — QR code points here to verify a proof."""
    s = store.get_signed_statement(statement_id)
    if not s:
        raise HTTPException(status_code=404, detail="Proof not found")
    return {
        "id": statement_id,
        "statement": s["statement"],
        "signature": s["signature"],
        "public_key": s["public_key"],
        "algorithm": s["algorithm"],
        "signature_valid": verify_statement(s),
    }
    # ---------- Deliverable 5: Polygon anchoring ----------

@app.post("/batches/{batch_id}/anchor")
def anchor_one_batch(batch_id: str):
    """Anchor a single sealed batch's Merkle root."""
    try:
        return store.anchor_batch(batch_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/batches/anchor-all")
def anchor_all_batches():
    """Anchor all unanchored sealed batches (called by nightly job)."""
    return {"anchored": store.anchor_unanchored()}


@app.get("/batches/anchored")
def list_anchored():
    """List batches that have been anchored."""
    return [b for b in store.list_batches() if b.get("anchored")]

    # ---------- Deliverable 10: Query/response threads + audit trail ----------

@app.post("/threads")
def create_thread(payload: dict):
    return store.create_thread(
        payload["evidence_sha"],
        payload.get("subject", "Verification query"),
        payload.get("opened_by", "verifier"),
    )


@app.post("/threads/{thread_id}/messages")
def add_message(thread_id: str, payload: dict):
    try:
        return store.add_thread_message(
            thread_id,
            payload.get("author", "verifier"),
            payload.get("body", ""),
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/threads")
def list_threads(evidence_sha: str | None = None):
    return store.list_threads(evidence_sha)


@app.post("/audit")
def add_audit(payload: dict):
    return store.add_audit(
        payload["entity_type"],
        payload["entity_id"],
        payload["action"],
        payload.get("actor_id", "verifier"),
        payload.get("notes"),
    )


@app.get("/audit")
def list_audit(entity_id: str | None = None):
    return store.list_audit(entity_id)

    # ---------- Deliverable 8: Arrow Green Certification ----------

@app.post("/certification/evaluate")
def certification_evaluate(payload: dict):
    return evaluate_certification(
        data_completeness=payload.get("data_completeness", 0.0),
        peer_rank_percentile=payload.get("peer_rank_percentile"),
        unresolved_flags=payload.get("unresolved_flags", 0),
        resolved_anomalies=payload.get("resolved_anomalies", 0),
        months_complete=payload.get("months_complete", 0),
        verified_backed_ratio=payload.get("verified_backed_ratio", 0.0),
        third_party_audit_passed=payload.get("third_party_audit_passed", False),
        on_time_submissions=payload.get("on_time_submissions", False),
    )

# ---------- Deliverable 9: Private normalised leaderboard ----------

@app.post("/leaderboard/compute")
def leaderboard_compute(payload: dict):
    view = payload.get("view", "owner")
    entries = payload.get("entries", [])
    return build_leaderboard(entries, view=view)


@app.get("/leaderboard")
def leaderboard_from_db(view: str = "owner"):
    if not db_available():
        return {
            "connected": False,
            "message": "DATABASE_URL not set",
            "groups": {},
        }
    entries = fetch_leaderboard_entries()
    return {
        "connected": True,
        "groups": build_leaderboard(entries, view=view),
    }