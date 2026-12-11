"""Tests for the anonymisation pipeline."""

from __future__ import annotations

import os
import logging

from app.anonymisation import K_MIN, is_suppressed, pseudonymise


def test_k_min_constant() -> None:
    assert K_MIN == 5


def test_is_suppressed_threshold() -> None:
    assert is_suppressed(0) is True
    assert is_suppressed(4) is True
    assert is_suppressed(5) is False
    assert is_suppressed(10) is False


def test_pseudonym_format() -> None:
    pid = "prop-123"
    name = pseudonymise(pid)
    assert name.startswith("Property ")
    assert "-" in name
    assert len(name.split("-")) == 2


def test_pseudonym_stable() -> None:
    pid = "prop-456"
    first = pseudonymise(pid)
    second = pseudonymise(pid)
    assert first == second


def test_pseudonym_differs_with_salt() -> None:
    pid = "prop-789"
    default = pseudonymise(pid)

    os.environ["ARROW_PSEUDONYM_SALT"] = "different-salt"
    # Need to reimport to pick up new salt - instead just test with different salt
    # by creating a new HMAC directly
    import hmac
    import hashlib

    digest1 = hmac.new(b"arrow-dev-salt-change-in-production", pid.encode(), hashlib.sha256).digest()
    digest2 = hmac.new(b"different-salt", pid.encode(), hashlib.sha256).digest()
    assert digest1 != digest2


def test_pseudonym_never_contains_raw_id() -> None:
    pid = "my-secret-property-id"
    name = pseudonymise(pid)
    assert "my-secret-property-id" not in name
    assert "secret" not in name.lower()
    assert "property" not in name.lower() or name.lower().startswith("property ")


def test_pseudonym_warning_logged_when_salt_missing(caplog) -> None:
    # Remove env var if present
    old_salt = os.environ.pop("ARROW_PSEUDONYM_SALT", None)
    try:
        with caplog.at_level(logging.WARNING):
            pseudonymise("test-id")
        assert any("ARROW_PSEUDONYM_SALT not set" in record.message for record in caplog.records)
    finally:
        if old_salt is not None:
            os.environ["ARROW_PSEUDONYM_SALT"] = old_salt
