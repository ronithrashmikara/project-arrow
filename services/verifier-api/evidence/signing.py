"""Ed25519 digital signatures for verifier statements (Deliverable 6)."""
from __future__ import annotations

import json
from typing import Any

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

# Demo key for local dev. In production, persist securely (env/KMS).
_PRIVATE_KEY = Ed25519PrivateKey.generate()
_PUBLIC_KEY = _PRIVATE_KEY.public_key()


def get_public_key_hex() -> str:
    return _PUBLIC_KEY.public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def _canonical(statement: dict[str, Any]) -> bytes:
    return json.dumps(statement, sort_keys=True, separators=(",", ":")).encode()


def sign_statement(statement: dict[str, Any]) -> dict[str, Any]:
    """Canonical-JSON sign a statement dict; return statement + signature + pubkey."""
    canonical = _canonical(statement)
    sig = _PRIVATE_KEY.sign(canonical).hex()
    return {
        "statement": statement,
        "signature": sig,
        "public_key": get_public_key_hex(),
        "algorithm": "Ed25519",
    }


def verify_statement(signed: dict[str, Any]) -> bool:
    """Verify a signed statement using its embedded/known public key."""
    try:
        statement = signed["statement"]
        sig_hex = signed["signature"]
        pub_hex = signed.get("public_key") or get_public_key_hex()
        canonical = _canonical(statement)
        pub = Ed25519PublicKey.from_public_bytes(bytes.fromhex(pub_hex))
        pub.verify(bytes.fromhex(sig_hex), canonical)
        return True
    except Exception:
        return False