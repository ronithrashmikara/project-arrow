from evidence.signing import get_public_key_hex, sign_statement, verify_statement


def test_sign_and_verify():
    stmt = {"evidence": "abc123", "decision": "approved", "verifier": "savinthi"}
    signed = sign_statement(stmt)
    assert "signature" in signed
    assert len(signed["signature"]) == 128
    assert verify_statement(signed) is True


def test_tampered_statement_fails():
    stmt = {"evidence": "abc123", "decision": "approved"}
    signed = sign_statement(stmt)
    signed["statement"]["decision"] = "rejected"
    assert verify_statement(signed) is False


def test_public_key_hex_length():
    assert len(get_public_key_hex()) == 64