import os
import tempfile
from evidence.store import EvidenceStore


def _new_store():
    d = tempfile.mkdtemp()
    return EvidenceStore(os.path.join(d, "store.json"))


def test_thread_and_messages():
    s = _new_store()
    t = s.create_thread("sha-abc", "Need proof", "verifier1")
    assert t["status"] == "open"
    m = s.add_thread_message(t["id"], "hotel_rep", "Here is the invoice")
    assert m["body"] == "Here is the invoice"
    threads = s.list_threads("sha-abc")
    assert len(threads) == 1
    assert len(threads[0]["messages"]) == 1


def test_audit_trail_append_only():
    s = _new_store()
    s.add_audit("evidence", "sha-abc", "approved", "verifier1")
    s.add_audit("evidence", "sha-abc", "signed", "verifier1")
    logs = s.list_audit("sha-abc")
    assert len(logs) == 2
    assert logs[0]["action"] == "approved"
    assert logs[1]["action"] == "signed"