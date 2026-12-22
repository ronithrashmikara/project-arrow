import os

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from evidence import sha256_bytes
from evidence.anomaly import score_batch, score_item
from evidence.hashing import difference_hash, is_near_duplicate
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
    """Check if an uploaded bill image is an exact or near duplicate."""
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