"""Deliverable 5: Polygon anchoring of sealed Merkle roots.

Supports:
- Live mode: Polygon Amoy RPC + private key via web3.py (if configured)
- Dry-run/mock mode: deterministic simulated tx hash when RPC/key not set
"""
from __future__ import annotations

import hashlib
import os
from datetime import datetime, timezone
from typing import Any

POLYGON_AMOY_CHAIN_ID = 80002
POLYGON_AMOY_RPC = os.getenv("POLYGON_AMOY_RPC", "")
POLYGON_PRIVATE_KEY = os.getenv("POLYGON_PRIVATE_KEY", "")
REGISTRY_ADDRESS = os.getenv("EVIDENCE_REGISTRY_ADDRESS", "")


def _mock_tx_hash(batch_id: str, root: str) -> str:
    """Deterministic pseudo-tx hash for dry-run mode."""
    seed = f"{batch_id}:{root}".encode()
    return "0x" + hashlib.sha256(seed).hexdigest()


def anchor_root(batch_id: str, root: str) -> dict[str, Any]:
    """Anchor a Merkle root. Returns tx details."""
    anchored_at = datetime.now(timezone.utc).isoformat()

    if POLYGON_AMOY_RPC and POLYGON_PRIVATE_KEY and REGISTRY_ADDRESS:
        try:
            from web3 import Web3

            w3 = Web3(Web3.HTTPProvider(POLYGON_AMOY_RPC))
            acct = w3.eth.account.from_key(POLYGON_PRIVATE_KEY)
            abi = [
                {
                    "inputs": [
                        {"internalType": "string", "name": "batchId", "type": "string"},
                        {"internalType": "bytes32", "name": "merkleRoot", "type": "bytes32"},
                    ],
                    "name": "anchorBatch",
                    "outputs": [],
                    "stateMutability": "nonpayable",
                    "type": "function",
                }
            ]
            contract = w3.eth.contract(
                address=Web3.to_checksum_address(REGISTRY_ADDRESS), abi=abi
            )
            root_bytes = (
                bytes.fromhex(root) if len(root) == 64 else bytes.fromhex(root.zfill(64))
            )
            tx = contract.functions.anchorBatch(batch_id, root_bytes).build_transaction(
                {
                    "from": acct.address,
                    "nonce": w3.eth.get_transaction_count(acct.address),
                    "chainId": POLYGON_AMOY_CHAIN_ID,
                    "gas": 200000,
                    "gasPrice": w3.eth.gas_price,
                }
            )
            signed = acct.sign_transaction(tx)
            tx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)
            return {
                "mode": "polygon-amoy",
                "batch_id": batch_id,
                "root": root,
                "tx_hash": "0x" + tx_hash.hex().replace("0x", ""),
                "chain_id": POLYGON_AMOY_CHAIN_ID,
                "anchored_at": anchored_at,
            }
        except Exception as e:
            return {
                "mode": "polygon-error",
                "batch_id": batch_id,
                "root": root,
                "tx_hash": None,
                "error": str(e),
                "anchored_at": anchored_at,
            }

    return {
        "mode": "dry-run",
        "batch_id": batch_id,
        "root": root,
        "tx_hash": _mock_tx_hash(batch_id, root),
        "chain_id": POLYGON_AMOY_CHAIN_ID,
        "anchored_at": anchored_at,
    }