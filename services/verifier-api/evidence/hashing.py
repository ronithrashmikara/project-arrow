"""Digital fingerprints (SHA-256) + perceptual image hashes for duplicate bill detection."""
import hashlib
import io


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


# ---------- Perceptual image hashing (duplicate bill detection) ----------

def _to_grayscale_8x8(data: bytes) -> list[int] | None:
    """Decode image and downsample to 8x8 grayscale pixels."""
    try:
        from PIL import Image
    except ImportError:
        return None
    try:
        img = Image.open(io.BytesIO(data)).convert("L").resize((8, 8))
        return list(img.getdata())
    except Exception:
        return None


def average_hash(data: bytes) -> str | None:
    """8x8 average hash (aHash) as 16-char hex. None if not an image."""
    pixels = _to_grayscale_8x8(data)
    if pixels is None:
        return None
    avg = sum(pixels) / len(pixels)
    bits = "".join("1" if p >= avg else "0" for p in pixels)
    return f"{int(bits, 2):016x}"


def difference_hash(data: bytes) -> str | None:
    """8x8 difference hash (dHash) as 16-char hex. None if not an image."""
    try:
        from PIL import Image
    except ImportError:
        return None
    try:
        img = Image.open(io.BytesIO(data)).convert("L").resize((9, 8))
        pixels = list(img.getdata())
    except Exception:
        return None
    bits = ""
    for row in range(8):
        for col in range(8):
            left = pixels[row * 9 + col]
            right = pixels[row * 9 + col + 1]
            bits += "1" if left > right else "0"
    return f"{int(bits, 2):016x}"


def hamming_distance(hex_a: str, hex_b: str) -> int:
    """Number of differing bits between two equal-length hex hashes."""
    if not hex_a or not hex_b or len(hex_a) != len(hex_b):
        return 999
    val = int(hex_a, 16) ^ int(hex_b, 16)
    return val.bit_count()


def is_near_duplicate(hash_a: str | None, hash_b: str | None, threshold: int = 5) -> bool:
    """True if two perceptual hashes are within threshold Hamming distance."""
    if not hash_a or not hash_b:
        return False
    return hamming_distance(hash_a, hash_b) <= threshold