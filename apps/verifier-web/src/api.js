// Shared API helper for verifier-web → services/verifier-api
const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8001";

async function req(path, options = {}) {
  const res = await fetch(`${API}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.message || `Request failed (${res.status})`);
  }
  return data;
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  API_BASE: API,

  // Health
  health: () => req("/health"),

  // Queue / risk
  getQueue: () => req("/queue"),
  scoreRisk: (payload) => req("/risk/score", json("POST", payload)),

  // Evidence
  getPending: () => req("/evidence/pending"),
  registerEvidence: (file, submissionId) => {
    const fd = new FormData();
    fd.append("file", file);
    if (submissionId) fd.append("submission_id", submissionId);
    return req("/evidence/register", { method: "POST", body: fd });
  },
  deletePending: (sha) => req(`/evidence/pending/${sha}`, { method: "DELETE" }),
  verifyEvidence: (file) => {
    const fd = new FormData();
    fd.append("file", file);
    return req("/evidence/verify", { method: "POST", body: fd });
  },
  checkDuplicate: (file) => {
    const fd = new FormData();
    fd.append("file", file);
    return req("/evidence/check-duplicate", { method: "POST", body: fd });
  },

  // Batches / Merkle / anchoring
  sealBatch: () => req("/batches/seal", { method: "POST" }),
  getBatches: () => req("/batches"),
  anchorBatch: (batchId) => req(`/batches/${batchId}/anchor`, { method: "POST" }),
  anchorAll: () => req("/batches/anchor-all", { method: "POST" }),
  getAnchored: () => req("/batches/anchored"),

  // Statements / public proof
  signStatement: (payload) => req("/statements/sign", json("POST", payload)),
  getStatements: () => req("/statements"),
  verifyStatement: (payload) => req("/statements/verify", json("POST", payload)),
  getPublicProof: (id) => req(`/public/proof/${id}`),

  // Certification
  evaluateCertification: (payload) =>
    req("/certification/evaluate", json("POST", payload)),

  // Leaderboard — DB-backed (view = "verifier" or "owner")
  getLeaderboard: (view = "owner") =>
    req(`/leaderboard?view=${encodeURIComponent(view)}`),

  // Leaderboard — compute from provided entries (tests / manual)
  computeLeaderboard: (entries, view = "owner") =>
    req("/leaderboard/compute", json("POST", { entries, view })),

  // Threads + audit
  createThread: (payload) => req("/threads", json("POST", payload)),
  getThreads: (sha) =>
    req(sha ? `/threads?evidence_sha=${encodeURIComponent(sha)}` : "/threads"),
  addThreadMessage: (threadId, payload) =>
    req(`/threads/${threadId}/messages`, json("POST", payload)),
  addAudit: (payload) => req("/audit", json("POST", payload)),
  getAudit: (entityId) =>
    req(entityId ? `/audit?entity_id=${encodeURIComponent(entityId)}` : "/audit"),
};