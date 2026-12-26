"""Anonymisation pipeline: pseudonymisation and k-anonymity suppression."""

from __future__ import annotations

import hashlib
import hmac
import logging
import os

logger = logging.getLogger(__name__)

K_MIN = 5

_PSEUDONYM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"

_DEV_SALT = b"arrow-dev-salt-change-in-production"


def _get_salt() -> bytes:
    salt = os.getenv("ARROW_PSEUDONYM_SALT")
    if salt:
        return salt.encode("utf-8")
    logger.warning("ARROW_PSEUDONYM_SALT not set, using development default")
    return _DEV_SALT


def pseudonymise(property_id: str) -> str:
    """Stable, non-reversible display name - e.g. 'Property H-42'.

    Uses HMAC-SHA256 keyed by ARROW_PSEUDONYM_SALT. Falls back to a
    development salt with a warning if the environment variable is missing.
    """
    salt = _get_salt()
    digest = hmac.new(salt, property_id.encode("utf-8"), hashlib.sha256).digest()
    letter = _PSEUDONYM_ALPHABET[digest[0] % len(_PSEUDONYM_ALPHABET)]
    number = 10 + (int.from_bytes(digest[1:3], "big") % 89)
    return f"Property {letter}-{number}"


def is_suppressed(group_size: int) -> bool:
    """True when the group size is below the k-anonymity threshold."""
    return group_size < K_MIN
