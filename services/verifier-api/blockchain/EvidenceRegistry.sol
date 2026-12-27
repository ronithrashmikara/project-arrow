// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract EvidenceRegistry {
    address public owner;

    struct BatchRecord {
        bytes32 merkleRoot;
        uint256 anchoredAt;
        string batchId;
        address anchoredBy;
    }

    mapping(bytes32 => BatchRecord) private records;
    bytes32[] public allRoots;

    event BatchAnchored(
        string batchId,
        bytes32 merkleRoot,
        uint256 anchoredAt,
        address anchoredBy
    );

    modifier onlyOwner() {
        require(msg.sender == owner, "Not authorized");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function anchorBatch(string calldata batchId, bytes32 merkleRoot) external onlyOwner {
        bytes32 key = keccak256(abi.encodePacked(batchId));
        require(records[key].anchoredAt == 0, "Batch already anchored");

        records[key] = BatchRecord({
            merkleRoot: merkleRoot,
            anchoredAt: block.timestamp,
            batchId: batchId,
            anchoredBy: msg.sender
        });
        allRoots.push(merkleRoot);

        emit BatchAnchored(batchId, merkleRoot, block.timestamp, msg.sender);
    }

    function getBatch(string calldata batchId)
        external
        view
        returns (bytes32 merkleRoot, uint256 anchoredAt, address anchoredBy)
    {
        BatchRecord memory r = records[keccak256(abi.encodePacked(batchId))];
        return (r.merkleRoot, r.anchoredAt, r.anchoredBy);
    }

    function totalAnchored() external view returns (uint256) {
        return allRoots.length;
    }
}