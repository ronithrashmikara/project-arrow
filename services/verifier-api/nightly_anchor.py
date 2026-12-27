"""Nightly job: anchor all unanchored sealed batches to Polygon (or dry-run)."""
import os
from evidence.store import EvidenceStore

store = EvidenceStore(
    os.path.join(os.path.dirname(__file__), "data", "evidence_store.json")
)


def main():
    results = store.anchor_unanchored()
    if not results:
        print("No unanchored batches found.")
    else:
        for r in results:
            print(f"[{r.get('mode')}] {r.get('batch_id')} -> {r.get('tx_hash')}")


if __name__ == "__main__":
    main()