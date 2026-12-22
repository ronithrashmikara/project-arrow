"""Step 1: make a digital fingerprint (SHA-256) of a file.

Same file -> always the same fingerprint.
Change even 1 byte -> a completely different fingerprint.
"""
import hashlib


def sha256_bytes(data: bytes) -> str:
    """Fingerprint of raw bytes, as a 64-character hex string."""
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: str) -> str:
    """Fingerprint of a file (e.g. a bill photo). Reads in chunks so big files are fine."""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()