from evidence.anchoring import anchor_root, _mock_tx_hash


def test_mock_tx_hash_deterministic():
    h1 = _mock_tx_hash("batch-1", "a" * 64)
    h2 = _mock_tx_hash("batch-1", "a" * 64)
    assert h1 == h2
    assert h1.startswith("0x")
    assert len(h1) == 66


def test_anchor_root_dry_run():
    res = anchor_root("batch-123", "b" * 64)
    assert res["mode"] in ("dry-run", "polygon-amoy", "polygon-error")
    assert res["batch_id"] == "batch-123"
    assert res["root"] == "b" * 64
    assert res["anchored_at"]
    if res["mode"] == "dry-run":
        assert res["tx_hash"].startswith("0x")