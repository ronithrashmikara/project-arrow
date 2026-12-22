"""Run:  python demo.py
Shows the whole idea with 4 fake bills."""
from evidence import sha256_bytes, get_root, get_proof, verify_proof

bills = [b"CEB bill Jan", b"CEB bill Feb", b"LPG bill Jan", b"Water bill Jan"]
hashes = [sha256_bytes(b) for b in bills]

print("1) Fingerprints of each bill:")
for b, h in zip(bills, hashes):
    print(f"   {b.decode():15s} -> {h[:16]}...")

root = get_root(hashes)
print("\n2) ONE root for all bills (this goes on the blockchain):")
print("  ", root)

proof = get_proof(hashes, 1)
print("\n3) Check bill #2 is genuine:", verify_proof(hashes[1], proof, root))

fake = sha256_bytes(b"CEB bill Feb (EDITED)")
print("4) Check an edited bill:      ", verify_proof(fake, proof, root))