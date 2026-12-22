import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
from evidence import sha256_bytes, sha256_file, get_root, get_proof, verify_proof


def make_hashes(n):
    return [sha256_bytes(f"bill-{i}".encode()) for i in range(n)]


def test_same_data_same_hash():
    assert sha256_bytes(b"abc") == sha256_bytes(b"abc")


def test_one_byte_change_changes_hash():
    assert sha256_bytes(b"abc") != sha256_bytes(b"abd")


def test_file_hash_matches_bytes_hash(tmp_path):
    p = tmp_path / "bill.jpg"
    p.write_bytes(b"fake image data")
    assert sha256_file(str(p)) == sha256_bytes(b"fake image data")


@pytest.mark.parametrize("n", [1, 2, 3, 4, 5, 7, 8, 16, 33])
def test_every_proof_verifies(n):
    hashes = make_hashes(n)
    root = get_root(hashes)
    for i, h in enumerate(hashes):
        assert verify_proof(h, get_proof(hashes, i), root)


def test_tamper_is_detected():
    """Acceptance target: 100% of edited records detected."""
    hashes = make_hashes(10)
    root = get_root(hashes)
    for i in range(10):
        proof = get_proof(hashes, i)
        edited = sha256_bytes(f"EDITED-{i}".encode())
        assert not verify_proof(edited, proof, root)


def test_wrong_root_fails():
    hashes = make_hashes(5)
    other_root = get_root(make_hashes(6))
    assert not verify_proof(hashes[0], get_proof(hashes, 0), other_root)


def test_proof_for_wrong_position_fails():
    hashes = make_hashes(8)
    root = get_root(hashes)
    assert not verify_proof(hashes[1], get_proof(hashes, 0), root)


def test_empty_batch_rejected():
    with pytest.raises(ValueError):
        get_root([])