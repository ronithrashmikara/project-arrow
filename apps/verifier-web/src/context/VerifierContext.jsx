import React, { createContext, useContext, useState, useRef, useCallback } from "react";

/*
  Shared state for the verifier pages.
  - submissions: the review queue (lives here so it survives page changes)
  - auditLog: append-only. Entries are ONLY created by logEvent() when the verifier acts.
    There is no edit or delete function on purpose.
  - Each new entry is chained to the previous one with SHA-256 (tamper-evident).
*/

const INITIAL_SUBMISSIONS = [
  {
    id: "GH-4821", property: "Kandy", month: "August 2026", completeness: 92, status: "Pending",
    queries: [], risk: 68, riskReason: "Diesel is 6x last year and has no receipt",
    items: [
      { name: "Electricity", entered: "2,340 kWh", lastYear: "2,180", evidence: "bill.jpg", trust: "Evidence-backed", decision: null },
      { name: "Diesel", entered: "3,000 L", lastYear: "500", evidence: "—", trust: "Self-declared", flagged: true, decision: null },
      { name: "LPG", entered: "6 × 12.5 kg", lastYear: "5 × 12.5", evidence: "receipt", trust: "Evidence-backed", decision: null },
      { name: "Water", entered: "212 m³", lastYear: "198", evidence: "NWSDB", trust: "Evidence-backed", decision: null },
    ],
  },
  {
    id: "HT-1170", property: "Galle", month: "August 2026", completeness: 100, status: "Pending",
    queries: [], risk: 9, riskReason: "Within the normal range",
    items: [
      { name: "Electricity", entered: "1,200 kWh", lastYear: "1,150", evidence: "bill.jpg", trust: "Evidence-backed", decision: null },
    ],
  },
  {
    id: "HS-0932", property: "Ella", month: "July 2026", completeness: 74, status: "Flagged",
    queries: [], risk: 82, riskReason: "Diesel is 4x last year, no receipt, data only 74% complete",
    items: [
      { name: "Diesel", entered: "800 L", lastYear: "200", evidence: "—", trust: "Self-declared", flagged: true, decision: null },
    ],
  },
  {
    id: "BV-2203", property: "Bentota", month: "August 2026", completeness: 88, status: "Pending",
    queries: [], risk: 22, riskReason: "Water use slightly above last year",
    items: [
      { name: "Water", entered: "300 m³", lastYear: "280", evidence: "NWSDB", trust: "Evidence-backed", decision: null },
    ],
  },
];

const SEED_LOG = [
  { id: "seed-2", time: "2026-09-02T10:20:00Z", actor: "Verifier", submission: "JL-0711", property: "Jetwing Lighthouse", month: "July 2026", action: "Returned for correction", notes: "Diesel figure mismatch.", hash: null },
  { id: "seed-1", time: "2026-09-01T09:05:00Z", actor: "Verifier", submission: "CG-0702", property: "Cinnamon Grand", month: "July 2026", action: "Submission approved", notes: "All bills verified.", hash: null },
];

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const VerifierContext = createContext(null);
export const useVerifier = () => useContext(VerifierContext);

export function VerifierProvider({ children }) {
  const [submissions, setSubmissions] = useState(INITIAL_SUBMISSIONS);
  const [auditLog, setAuditLog] = useState(SEED_LOG);
  const chain = useRef(Promise.resolve());
  const lastHash = useRef("GENESIS");

  // The ONLY way to add to the audit log. No edit, no delete.
  const logEvent = useCallback((event) => {
    const entry = { time: new Date().toISOString(), actor: "Verifier", ...event };
    chain.current = chain.current.then(async () => {
      const hash = await sha256Hex(lastHash.current + JSON.stringify(entry));
      const full = { ...entry, id: hash.slice(0, 12), hash, prevHash: lastHash.current };
      lastHash.current = hash;
      setAuditLog((log) => [full, ...log]);
    });
  }, []);

  const fixStatus = (s, items) =>
    s.status === "Queried" && !items.some((it) => it.decision === "Queried") ? "Pending" : s.status;

  const approveLine = (sub, idx) => {
    setSubmissions((list) =>
      list.map((s) => {
        if (s.id !== sub.id) return s;
        const name = s.items[idx].name;
        const items = s.items.map((it, i) => (i === idx ? { ...it, decision: "Approved" } : it));
        const queries = s.queries.map((q) => (q.item === name && q.status === "Open" ? { ...q, status: "Resolved" } : q));
        return { ...s, items, queries, status: fixStatus(s, items) };
      })
    );
    logEvent({ submission: sub.id, property: sub.property, month: sub.month, action: `Line approved: ${sub.items[idx].name}`, notes: "" });
  };

  // CREATE a query
  const queryLine = (sub, idx, message) => {
    const q = { id: `q-${Date.now()}`, item: sub.items[idx].name, message, status: "Open" };
    setSubmissions((list) =>
      list.map((s) =>
        s.id !== sub.id
          ? s
          : { ...s, status: "Queried", queries: [...s.queries, q], items: s.items.map((it, i) => (i === idx ? { ...it, decision: "Queried" } : it)) }
      )
    );
    logEvent({ submission: sub.id, property: sub.property, month: sub.month, action: `Query sent: ${q.item}`, notes: message });
  };

  // UPDATE a query (only while it is still open)
  const editQuery = (sub, queryId, message) => {
    const q = sub.queries.find((x) => x.id === queryId);
    if (!q) return;
    setSubmissions((list) =>
      list.map((s) => (s.id !== sub.id ? s : { ...s, queries: s.queries.map((x) => (x.id === queryId ? { ...x, message } : x)) }))
    );
    logEvent({ submission: sub.id, property: sub.property, month: sub.month, action: `Query edited: ${q.item}`, notes: message });
  };

  // DELETE (withdraw) a query. The audit log still keeps a record of it.
  const withdrawQuery = (sub, queryId) => {
    const q = sub.queries.find((x) => x.id === queryId);
    if (!q) return;
    setSubmissions((list) =>
      list.map((s) => {
        if (s.id !== sub.id) return s;
        const queries = s.queries.filter((x) => x.id !== queryId);
        const items = s.items.map((it) =>
          it.name === q.item && it.decision === "Queried" && !queries.some((x) => x.item === it.name && x.status === "Open")
            ? { ...it, decision: null }
            : it
        );
        return { ...s, queries, items, status: fixStatus(s, items) };
      })
    );
    logEvent({ submission: sub.id, property: sub.property, month: sub.month, action: `Query withdrawn: ${q.item}`, notes: q.message });
  };

  const finalise = (sub, status, notes) => {
    setSubmissions((list) =>
      list.map((s) =>
        s.id !== sub.id
          ? s
          : { ...s, status, items: status === "Approved" ? s.items.map((i) => ({ ...i, decision: "Approved" })) : s.items }
      )
    );
    logEvent({
      submission: sub.id, property: sub.property, month: sub.month,
      action: status === "Approved" ? "Submission approved" : "Returned for correction",
      notes,
    });
  };

  // CREATE a manual audit note (append-only: notes can be added, never edited or deleted)
  const addNote = (subId, notes) => {
    const sub = submissions.find((s) => s.id === subId);
    if (!sub) return;
    logEvent({ submission: sub.id, property: sub.property, month: sub.month, action: "Manual note", notes });
  };

  return (
    <VerifierContext.Provider value={{ submissions, auditLog, approveLine, queryLine, editQuery, withdrawQuery, finalise, addNote }}>
      {children}
    </VerifierContext.Provider>
  );
}