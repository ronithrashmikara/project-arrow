from evidence.anomaly import score_item, score_batch


def test_duplicate_increases_risk():
    item = {"size": 1000, "duplicate_count": 2}
    res = score_item(item)
    assert res["risk_score"] >= 40
    assert any("Duplicate" in e for e in res["explanations"])
    assert res["risk_level"] in ("medium", "high")


def test_large_amount_increases_risk():
    item = {"size": 1000, "amount": 900000}
    res = score_item(item)
    assert res["risk_score"] >= 15
    assert any("amount" in e.lower() for e in res["explanations"])


def test_clean_item_low_risk():
    item = {"size": 500, "duplicate_count": 0, "amount": 0, "days_after_period": 0}
    res = score_item(item)
    assert res["risk_level"] == "low"
    assert res["risk_score"] < 30


def test_batch_scores_all():
    items = [{"size": 100}, {"size": 200, "duplicate_count": 1}, {"size": 300}]
    out = score_batch(items)
    assert len(out) == 3
    assert all("risk_score" in r for r in out)