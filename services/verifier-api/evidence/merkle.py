"""Step 2: Merkle tree.

Many fingerprints -> ONE short "root" fingerprint.
Only the root is saved on the blockchain at night.
Later, a small "proof" shows that one bill was part of that root.
If any bill is edited, its proof fails.
"""
import hashlib

LEAF = b"\x00"   # prefix for leaves
NODE = b"\x01"   # prefix for inner nodes (stops leaf/node confusion attacks)


def _h(data: bytes) -> bytes:
    return hashlib.sha256(data).digest()


def _leaf(file_hash_hex: str) -> bytes:
    return _h(LEAF + bytes.fromhex(file_hash_hex))


def _pair(a: bytes, b: bytes) -> bytes:
    # Sorted pair: order of the two children does not matter,
    # so a proof is just a list of hashes (no left/right flags).
    lo, hi = sorted((a, b))
    return _h(NODE + lo + hi)


def build_tree(file_hashes: list[str]) -> list[list[bytes]]:
    """Return all levels of the tree. levels[0] = leaves, levels[-1] = [root]."""
    if not file_hashes:
        raise ValueError("Need at least one hash")
    level = [_leaf(x) for x in file_hashes]
    levels = [level]
    while len(level) > 1:
        nxt = []
        for i in range(0, len(level), 2):
            left = level[i]
            right = level[i + 1] if i + 1 < len(level) else level[i]  # odd one: pair with itself
            nxt.append(_pair(left, right))
        level = nxt
        levels.append(level)
    return levels


def get_root(file_hashes: list[str]) -> str:
    """The single root fingerprint (hex) for a batch of bills."""
    return build_tree(file_hashes)[-1][0].hex()


def get_proof(file_hashes: list[str], index: int) -> list[str]:
    """Proof (list of hex hashes) that file_hashes[index] is in the batch."""
    levels = build_tree(file_hashes)
    proof = []
    for level in levels[:-1]:
        sibling = index ^ 1
        proof.append((level[sibling] if sibling < len(level) else level[index]).hex())
        index //= 2
    return proof


def verify_proof(file_hash_hex: str, proof: list[str], root_hex: str) -> bool:
    """True only if this file's fingerprint really belongs to the root."""
    node = _leaf(file_hash_hex)
    for p in proof:
        node = _pair(node, bytes.fromhex(p))
    return node.hex() == root_hex