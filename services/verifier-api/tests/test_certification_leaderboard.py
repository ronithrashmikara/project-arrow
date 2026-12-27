from evidence.certification import evaluate_certification
from evidence.leaderboard import normalise_intensity, build_leaderboard


def test_platinum_tier():
    res = evaluate_certification(
        data_completeness=1.0,
        peer_rank_percentile=0.98,
        unresolved_flags=0,
        resolved_anomalies=0,
        months_complete=12,
        verified_backed_ratio=1.0,
        third_party_audit_passed=True,
        on_time_submissions=True,
    )
    assert res["tier"] == "platinum"


def test_gold_tier():
    res = evaluate_certification(
        data_completeness=1.0,
        peer_rank_percentile=0.85,
        unresolved_flags=0,
        resolved_anomalies=1,
        months_complete=6,
        verified_backed_ratio=0.95,
        third_party_audit_passed=False,
        on_time_submissions=True,
    )
    assert res["tier"] == "gold"


def test_bronze_tier():
    res = evaluate_certification(
        data_completeness=0.95,
        peer_rank_percentile=None,
        unresolved_flags=0,
        resolved_anomalies=2,
        months_complete=1,
        verified_backed_ratio=0.7,
        third_party_audit_passed=False,
        on_time_submissions=True,
    )
    assert res["tier"] == "bronze"


def test_not_certified():
    res = evaluate_certification(data_completeness=0.5, on_time_submissions=False)
    assert res["tier"] is None


def test_normalise_intensity():
    assert normalise_intensity(1000, 100) == 10.0
    assert normalise_intensity(1000, 100, occupancy=0.5) == 20.0
    assert normalise_intensity(1000, 0) is None


def test_leaderboard_suppression():
    entries = [
        {"property_id": i, "category": "Boutique", "size_band": "S",
         "emissions_kg": 1000 + i * 10, "guest_nights": 100}
        for i in range(5)
    ]
    board = build_leaderboard(entries)
    assert board["Boutique|S"]["suppressed"] is False
    assert board["Boutique|S"]["entries"][0]["rank"] == 1

    small = build_leaderboard(entries[:3])
    assert small["Boutique|S"]["suppressed"] is True
    assert small["Boutique|S"]["entries"] == []