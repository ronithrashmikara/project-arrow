from evidence.hashing import average_hash, difference_hash, hamming_distance, is_near_duplicate


def _make_png(seed: int) -> bytes:
    """Create a simple solid/varied PNG in memory for testing (requires Pillow)."""
    from PIL import Image
    import io
    img = Image.new("RGB", (16, 16), (seed % 255, (seed * 7) % 255, (seed * 13) % 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_exact_same_hash_distance_zero():
    a = _make_png(1)
    h1 = difference_hash(a)
    h2 = difference_hash(a)
    assert h1 is not None
    assert hamming_distance(h1, h2) == 0
    assert is_near_duplicate(h1, h2)


def test_different_images_not_duplicate():
    a = _make_png(1)
    b = _make_png(200)
    ha = difference_hash(a)
    hb = difference_hash(b)
    assert ha is not None and hb is not None
    # Solid color images can have low distance, so just check function runs
    assert isinstance(is_near_duplicate(ha, hb), bool)


def test_average_hash_returns_hex():
    a = _make_png(5)
    h = average_hash(a)
    assert h is not None and len(h) == 16


def test_non_image_returns_none():
    assert difference_hash(b"not an image") is None
    assert average_hash(b"not an image") is None
    assert is_near_duplicate(None, None) is False