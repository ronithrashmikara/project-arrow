"""Evidence store: register files, pending items, Merkle batches, verify proofs, signed statements, anchoring, threads, audit."""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any

from evidence import sha256_bytes
from evidence.hashing import difference_hash, is_near_duplicate
from evidence.merkle import get_proof, get_root, verify_proof


class EvidenceStore:
    def __init__(self, path: str):
        self.path = path
        self._ensure()

    def _ensure(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        if not os.path.exists(self.path):
            self._save({
                "pending": [],
                "batches": [],
                "signed_statements": [],
                "threads": [],
                "audit": [],
            })

    def _load(self) -> dict[str, Any]:
        with open(self.path, "r", encoding="utf-8") as f:
            data = json.load(f)
        data.setdefault("pending", [])
        data.setdefault("batches", [])
        data.setdefault("signed_statements", [])
        data.setdefault("threads", [])
        data.setdefault("audit", [])
        return data

    def _save(self, data: dict[str, Any]):
        with open(self.path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)

    def register(self, filename: str, data: bytes, submission_id: str | None = None) -> dict[str, Any]:
        sha = sha256_bytes(data)
        phash = difference_hash(data)
        db = self._load()

        dup_count = 0
        near_dups = []

        for item in db["pending"]:
            if item["sha256"] == sha:
                dup_count += 1
            if is_near_duplicate(phash, item.get("phash")):
                near_dups.append({
                    "id": item.get("id"),
                    "filename": item.get("filename"),
                    "phash": item.get("phash"),
                })
        for batch in db["batches"]:
            if any(h == sha for h in batch.get("hashes", [])):
                dup_count += 1

        item = {
            "id": str(uuid.uuid4()),
            "filename": filename,
            "sha256": sha,
            "phash": phash,
            "size": len(data),
            "submission_id": submission_id,
            "duplicate_count": dup_count,
            "near_duplicates": near_dups,
            "registered_at": datetime.now(timezone.utc).isoformat(),
        }
        db["pending"].append(item)
        self._save(db)
        return item

    def list_pending(self) -> list[dict[str, Any]]:
        return self._load()["pending"]

    def delete_pending(self, sha256: str) -> bool:
        db = self._load()
        before = len(db["pending"])
        db["pending"] = [i for i in db["pending"] if i["sha256"] != sha256]
        if len(db["pending"]) == before:
            return False
        self._save(db)
        return True

    def seal(self) -> dict[str, Any]:
        db = self._load()
        pending = db["pending"]
        if not pending:
            raise ValueError("No pending evidence to seal.")

        hashes = [i["sha256"] for i in pending]
        root = get_root(hashes)
        batch = {
            "batch_id": str(uuid.uuid4()),
            "root": root,
            "hashes": hashes,
            "count": len(hashes),
            "sealed_at": datetime.now(timezone.utc).isoformat(),
            "anchored": False,
            "anchor_tx": None,
        }
        db["batches"].append(batch)
        db["pending"] = []
        self._save(db)
        return batch

    def list_batches(self) -> list[dict[str, Any]]:
        return self._load()["batches"]

    def verify(self, filename: str, data: bytes) -> dict[str, Any]:
        sha = sha256_bytes(data)
        db = self._load()

        for batch in db["batches"]:
            if sha in batch["hashes"]:
                idx = batch["hashes"].index(sha)
                proof = get_proof(batch["hashes"], idx)
                valid = verify_proof(sha, proof, batch["root"])
                return {
                    "filename": filename,
                    "sha256": sha,
                    "sealed": True,
                    "batch_id": batch["batch_id"],
                    "root": batch["root"],
                    "proof": proof,
                    "valid": valid,
                    "anchored": batch.get("anchored", False),
                    "anchor_tx": batch.get("anchor_tx"),
                }

        return {
            "filename": filename,
            "sha256": sha,
            "sealed": False,
            "valid": False,
            "message": "Not found in any sealed batch.",
        }

    # ---------- Signed statements ----------

    def add_signed_statement(self, statement_id: str, signed: dict[str, Any]) -> None:
        db = self._load()
        db["signed_statements"].append({"id": statement_id, **signed})
        self._save(db)

    def get_signed_statement(self, statement_id: str) -> dict[str, Any] | None:
        db = self._load()
        for s in db["signed_statements"]:
            if s["id"] == statement_id:
                return s
        return None

    def list_signed_statements(self) -> list[dict[str, Any]]:
        return self._load()["signed_statements"]

    # ---------- Deliverable 5: Polygon anchoring ----------

    def anchor_batch(self, batch_id: str) -> dict[str, Any]:
        from evidence.anchoring import anchor_root

        db = self._load()
        for b in db["batches"]:
            if b["batch_id"] == batch_id:
                if b.get("anchored"):
                    return {
                        "batch_id": batch_id,
                        "already_anchored": True,
                        "tx_hash": b.get("anchor_tx"),
                    }
                res = anchor_root(batch_id, b["root"])
                b["anchored"] = bool(res.get("tx_hash"))
                b["anchor_tx"] = res.get("tx_hash")
                b["anchor_mode"] = res.get("mode")
                b["anchored_at"] = res.get("anchored_at")
                self._save(db)
                return {**res, "already_anchored": False}
        raise KeyError(f"Batch not found: {batch_id}")

    def anchor_unanchored(self) -> list[dict[str, Any]]:
        """Nightly job: anchor all sealed batches that aren't on-chain yet."""
        db = self._load()
        results = []
        for b in db["batches"]:
            if not b.get("anchored"):
                results.append(self.anchor_batch(b["batch_id"]))
        return results

    # ---------- Deliverable 10: Query/response threads + audit trail ----------

    def create_thread(self, evidence_sha: str, subject: str, opened_by: str) -> dict[str, Any]:
        db = self._load()
        thread = {
            "id": str(uuid.uuid4()),
            "evidence_sha": evidence_sha,
            "subject": subject,
            "opened_by": opened_by,
            "status": "open",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "messages": [],
        }
        db["threads"].append(thread)
        self._save(db)
        return thread

    def add_thread_message(self, thread_id: str, author: str, body: str) -> dict[str, Any]:
        db = self._load()
        for t in db["threads"]:
            if t["id"] == thread_id:
                msg = {
                    "id": str(uuid.uuid4()),
                    "author": author,
                    "body": body,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                }
                t["messages"].append(msg)
                self._save(db)
                return msg
        raise KeyError(f"Thread not found: {thread_id}")

    def list_threads(self, evidence_sha: str | None = None) -> list[dict[str, Any]]:
        db = self._load()
        if evidence_sha:
            return [t for t in db["threads"] if t["evidence_sha"] == evidence_sha]
        return db["threads"]

    def add_audit(
        self,
        entity_type: str,
        entity_id: str,
        action: str,
        actor_id: str,
        notes: str | None = None,
    ) -> dict[str, Any]:
        db = self._load()
        entry = {
            "id": str(uuid.uuid4()),
            "entity_type": entity_type,
            "entity_id": entity_id,
            "action": action,
            "actor_id": actor_id,
            "notes": notes,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        db["audit"].append(entry)
        self._save(db)
        return entry

    def list_audit(self, entity_id: str | None = None) -> list[dict[str, Any]]:
        db = self._load()
        if entity_id:
            return [a for a in db["audit"] if a["entity_id"] == entity_id]
        return db["audit"]