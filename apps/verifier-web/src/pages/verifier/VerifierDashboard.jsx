<<<<<<< HEAD
import React, { useState } from "react";
import { Check, RotateCcw, AlertTriangle, FileText } from "lucide-react";

const SUBMISSIONS = [
  { 
    id: "GH-4821", property: "Kandy", month: "August 2026", completeness: 92, flags: 1, status: "Pending",
    items: [
      { name: "Electricity", entered: "2,340 kWh", lastAug: "2,180", evidence: "bill.jpg" },
      { name: "Diesel", entered: "3,000 L", lastAug: "500", evidence: "—", flagged: true },
      { name: "LPG", entered: "6 × 12.5 kg", lastAug: "5 × 12.5", evidence: "receipt" },
      { name: "Water", entered: "212 m³", lastAug: "198", evidence: "NWSDB" },
    ]
  },
  { 
    id: "HT-1170", property: "Galle", month: "August 2026", completeness: 100, flags: 0, status: "Pending",
    items: [{ name: "Electricity", entered: "1,200 kWh", lastAug: "1,150", evidence: "bill.jpg" }]
  },
  { 
    id: "HS-0932", property: "Ella", month: "July 2026", completeness: 74, flags: 2, status: "Flagged",
    items: [{ name: "Diesel", entered: "800 L", lastAug: "200", evidence: "—", flagged: true }]
  },
  { 
    id: "BV-2203", property: "Bentota", month: "August 2026", completeness: 88, flags: 0, status: "Pending",
    items: [{ name: "Water", entered: "300 m³", lastAug: "280", evidence: "NWSDB" }]
  },
];
=======
import React, { useMemo, useState } from "react";
import { Check, RotateCcw, FileText, AlertTriangle } from "lucide-react";
import { useVerifier } from "../../context/VerifierContext";
>>>>>>> feature/r4-verifier

const STATUS_STYLE = {
  Pending: "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
  Flagged: "text-warm-copper bg-warm-copper/10 border-warm-copper/20",
<<<<<<< HEAD
  Approved: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
};

export default function VerifierDashboard() {
  const [selected, setSelected] = useState(SUBMISSIONS[0]);
  const [comment, setComment] = useState("Please confirm the diesel figure or upload the receipt");
=======
  Queried: "text-white-text bg-white/10 border-white/20",
  Approved: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
  Returned: "text-misty-teal bg-misty-teal/10 border-misty-teal/20",
};

const TRUST_STYLE = {
  Verified: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
  "Evidence-backed": "text-misty-teal bg-misty-teal/10 border-misty-teal/20",
  "Self-declared": "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
};

const isOpen = (s) => (s.status === "Approved" || s.status === "Returned" ? 0 : 1);
const riskColor = (r) => (r >= 60 ? "bg-warm-copper" : r >= 30 ? "bg-sunset-gold" : "bg-electric-emerald");
const effectiveTrust = (item) => (item.decision === "Approved" ? "Verified" : item.trust);

function BillPreview({ item, month }) {
  if (!item) return null;
  if (item.evidence === "—") {
    return (
      <div className="w-full h-44 bg-midnight/40 border border-dashed border-warm-copper/40 rounded-lg flex flex-col items-center justify-center text-xs text-soft-glass gap-1">
        <AlertTriangle size={16} className="text-warm-copper" />
        <span>No evidence uploaded for {item.name}</span>
        <span>Send a query to ask for the receipt.</span>
      </div>
    );
  }
  return (
    <div className="w-full h-44 bg-midnight/40 border border-white/10 rounded-lg flex items-center justify-center gap-4 p-3">
      <svg viewBox="0 0 300 150" className="h-full rounded">
        <rect width="300" height="150" rx="6" fill="#f3f0e6" />
        <text x="16" y="26" fontSize="12" fontWeight="700" fill="#222">SAMPLE BILL · {item.name.toUpperCase()}</text>
        <line x1="16" y1="36" x2="284" y2="36" stroke="#bbb" />
        <text x="16" y="60" fontSize="10" fill="#555">Billing period: {month}</text>
        <text x="16" y="96" fontSize="20" fontWeight="700" fill="#111">{item.entered}</text>
        <text x="16" y="124" fontSize="9" fill="#777">Evidence file: {item.evidence}</text>
      </svg>
      <p className="text-[11px] text-soft-glass max-w-[180px]">
        Sample image. Real bill photos will come from the capture module. The verifier compares this picture with the
        entered value.
      </p>
    </div>
  );
}

export default function VerifierDashboard() {
  const { submissions, approveLine, queryLine, editQuery, withdrawQuery, finalise } = useVerifier();

  // Riskiest open submissions first, decided ones last
  const sorted = useMemo(
    () => [...submissions].sort((a, b) => isOpen(b) - isOpen(a) || b.risk - a.risk),
    [submissions]
  );

  const [selectedId, setSelectedId] = useState(sorted[0]?.id);
  const [lineIdx, setLineIdx] = useState(0);
  const [queryIdx, setQueryIdx] = useState(null);
  const [comment, setComment] = useState("");
  const [editingQueryId, setEditingQueryId] = useState(null);
  const [editText, setEditText] = useState("");

  const selected = submissions.find((s) => s.id === selectedId) || null;
  const decided = selected && (selected.status === "Approved" || selected.status === "Returned");

  const selectSubmission = (id) => {
    setSelectedId(id);
    setLineIdx(0);
    setQueryIdx(null);
    setComment("");
    setEditingQueryId(null);
  };

  const startQuery = (idx) => {
    setLineIdx(idx);
    setQueryIdx(idx);
    setComment(`Please confirm the ${selected.items[idx].name} figure or upload the receipt.`);
  };

  const sendQuery = () => {
    queryLine(selected, queryIdx, comment.trim());
    setQueryIdx(null);
    setComment("");
  };

  const canApprove =
    selected &&
    queryIdx === null &&
    selected.items.every((it) => it.decision !== "Queried" && (!it.flagged || it.decision === "Approved"));
>>>>>>> feature/r4-verifier

  return (
    <>
      <div className="flex justify-between items-end mb-2">
<<<<<<< HEAD
        <h3 className="text-lg font-semibold text-white-text">Submissions to review ({SUBMISSIONS.length})</h3>
        <div className="flex gap-2">
          <select className="bg-midnight border border-white/10 rounded-md px-3 py-1.5 text-xs text-soft-glass focus:outline-none focus:border-electric-emerald">
            <option>District: All</option>
            <option>Kandy</option>
            <option>Galle</option>
          </select>
          <select className="bg-midnight border border-white/10 rounded-md px-3 py-1.5 text-xs text-soft-glass focus:outline-none focus:border-electric-emerald">
            <option>Category: All</option>
            <option>Resort</option>
            <option>Boutique</option>
          </select>
=======
        <div>
          <h3 className="text-lg font-semibold text-white-text">Submissions to review ({submissions.filter(isOpen).length} open)</h3>
          <p className="text-xs text-soft-glass">Sorted by risk score, highest first.</p>
>>>>>>> feature/r4-verifier
        </div>
      </div>

      <div className="grid grid-cols-12 gap-6 items-start">
<<<<<<< HEAD
        
        {/* LEFT: Table Area */}
        <div className="col-span-5 glass-panel rounded-xl overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50">
              <tr>
                <th className="p-3 font-medium">Property</th>
                <th className="p-3 font-medium">Month</th>
                <th className="p-3 font-medium">Completeness</th>
                <th className="p-3 font-medium">Flags</th>
              </tr>
            </thead>
            <tbody>
              {SUBMISSIONS.map((sub) => (
                <tr 
                  key={sub.id}
                  onClick={() => setSelected(sub)}
                  className={`border-b border-white/5 cursor-pointer transition-colors text-xs
                    ${selected.id === sub.id ? "bg-white/10" : "hover:bg-white/5"}`}
                >
                  <td className="p-3">
                    <span className="text-soft-glass mr-1">{sub.id}</span> 
                    <span className="font-medium text-white-text">{sub.property}</span>
                  </td>
                  <td className="p-3 text-soft-glass">{sub.month.replace(" 2026", "")}</td>
                  <td className="p-3 text-soft-glass">{sub.completeness}%</td>
                  <td className="p-3">
                    {sub.flags > 0 ? (
                      <span className="text-warm-copper flex items-center gap-1">
                        <AlertTriangle size={12} /> {sub.flags}
                      </span>
                    ) : (
                      <span className="text-soft-glass">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* RIGHT: Detail Panel */}
        <div className="col-span-7 glass-panel rounded-xl flex flex-col">
          
          <div className="p-4 border-b border-white/10 flex justify-between items-center bg-forest-shadow/30">
            <h3 className="font-semibold text-sm">
              <span className="text-electric-emerald mr-2">{selected.id}</span> 
              {selected.property} · {selected.month}
            </h3>
            <span className={`px-2.5 py-1 rounded-full text-[10px] border ${STATUS_STYLE[selected.status] || STATUS_STYLE.Pending}`}>
              {selected.status}
            </span>
          </div>

          <div className="p-4 flex-1">
            <table className="w-full text-left text-sm mb-4">
              <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10">
                <tr>
                  <th className="py-2 font-medium">Item</th>
                  <th className="py-2 font-medium">Entered</th>
                  <th className="py-2 font-medium">Last Aug</th>
                  <th className="py-2 font-medium">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {selected.items.map((item, idx) => (
                  <tr key={idx} className="border-b border-white/5 text-xs">
                    <td className="py-2.5 text-soft-glass">{item.name}</td>
                    <td className={`py-2.5 ${item.flagged ? "text-warm-copper font-semibold" : "text-white-text"}`}>
                      {item.entered}
                    </td>
                    <td className="py-2.5 text-soft-glass">{item.lastAug}</td>
                    <td className="py-2.5 text-soft-glass flex items-center gap-1">
                      {item.evidence !== "—" ? (
                        <><FileText size={12} className="text-electric-emerald"/> {item.evidence}</>
                      ) : "—"}
=======
        {/* LEFT: queue */}
        <div className="col-span-5 glass-panel rounded-xl overflow-hidden flex flex-col">
          <div className="overflow-y-auto max-h-[calc(100vh-200px)]">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50 sticky top-0">
                <tr>
                  <th className="p-3 font-medium">Property</th>
                  <th className="p-3 font-medium">Month</th>
                  <th className="p-3 font-medium">Risk</th>
                  <th className="p-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((sub) => (
                  <tr
                    key={sub.id}
                    onClick={() => selectSubmission(sub.id)}
                    className={`border-b border-white/5 cursor-pointer transition-colors text-xs ${
                      selectedId === sub.id ? "bg-white/10" : "hover:bg-white/5"
                    }`}
                  >
                    <td className="p-3">
                      <span className="text-soft-glass mr-1">{sub.id}</span>
                      <span className="font-medium text-white-text">{sub.property}</span>
                    </td>
                    <td className="p-3 text-soft-glass">{sub.month.replace(" 2026", "")}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <span className="text-white-text w-6">{sub.risk}</span>
                        <div className="w-14 h-1.5 bg-midnight rounded-full overflow-hidden">
                          <div className={`h-full ${riskColor(sub.risk)}`} style={{ width: `${sub.risk}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] border ${STATUS_STYLE[sub.status]}`}>{sub.status}</span>
>>>>>>> feature/r4-verifier
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
<<<<<<< HEAD

            <div className="w-full h-32 bg-midnight/40 border border-dashed border-white/10 rounded-lg flex items-center justify-center text-xs text-soft-glass">
              [ bill photo viewer ]
            </div>
          </div>

          <div className="p-4 border-t border-white/10 bg-forest-shadow/20 space-y-4">
            <div>
              <label className="text-[11px] text-soft-glass mb-1 block">Comment to property</label>
              <input 
                type="text" 
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-xs focus:outline-none focus:border-electric-emerald text-white-text"
              />
            </div>
            <div className="flex gap-3">
              <button className="flex items-center gap-2 px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition">
                <Check size={14} /> Approve
              </button>
              <button className="flex items-center gap-2 px-4 py-2 rounded-md border border-white/20 text-xs font-medium hover:bg-white/5 transition">
                <RotateCcw size={14} /> Return for correction
              </button>
            </div>
          </div>

        </div>
=======
          </div>
        </div>

        {/* RIGHT: detail */}
        {selected ? (
          <div className="col-span-7 glass-panel rounded-xl flex flex-col">
            <div className="p-4 border-b border-white/10 flex justify-between items-center bg-forest-shadow/30">
              <h3 className="font-semibold text-sm">
                <span className="text-electric-emerald mr-2">{selected.id}</span>
                {selected.property} · {selected.month}
              </h3>
              <span className={`px-2.5 py-1 rounded-full text-[10px] border ${STATUS_STYLE[selected.status]}`}>{selected.status}</span>
            </div>

            <div className="px-4 pt-3 text-xs text-soft-glass flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${riskColor(selected.risk)}`} />
              <span>
                Risk {selected.risk}/100 · {selected.riskReason} · Completeness {selected.completeness}%
              </span>
            </div>

            <div className="p-4 flex-1">
              <table className="w-full text-left text-sm mb-4">
                <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10">
                  <tr>
                    <th className="py-2 font-medium">Item</th>
                    <th className="py-2 font-medium">Entered</th>
                    <th className="py-2 font-medium">Last year</th>
                    <th className="py-2 font-medium">Evidence</th>
                    <th className="py-2 font-medium">Trust</th>
                    <th className="py-2 font-medium text-right">Line</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((item, idx) => (
                    <tr
                      key={idx}
                      onClick={() => setLineIdx(idx)}
                      className={`border-b border-white/5 text-xs cursor-pointer ${lineIdx === idx ? "bg-white/5" : ""}`}
                    >
                      <td className="py-2.5 text-soft-glass">{item.name}</td>
                      <td className={`py-2.5 ${item.flagged ? "text-warm-copper font-semibold" : "text-white-text"}`}>{item.entered}</td>
                      <td className="py-2.5 text-soft-glass">{item.lastYear}</td>
                      <td className="py-2.5 text-soft-glass">
                        {item.evidence !== "—" ? (
                          <span className="flex items-center gap-1">
                            <FileText size={12} className="text-electric-emerald" /> {item.evidence}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] border whitespace-nowrap ${TRUST_STYLE[effectiveTrust(item)]}`}>
                          {effectiveTrust(item)}
                        </span>
                      </td>
                      <td className="py-2.5">
                        <div className="flex justify-end gap-1">
                          {item.decision === "Queried" && (
                            <span className="text-[9px] text-sunset-gold self-center mr-1">Queried</span>
                          )}
                          {!decided && item.decision !== "Approved" && (
                            <>
                              <button
                                onClick={(e) => { e.stopPropagation(); approveLine(selected, idx); }}
                                className="px-2 py-1 rounded border border-white/10 text-[10px] text-electric-emerald hover:bg-white/5"
                                title="Approve this line"
                              >
                                Approve
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); startQuery(idx); }}
                                className="px-2 py-1 rounded border border-white/10 text-[10px] text-sunset-gold hover:bg-white/5"
                                title="Ask the property about this line"
                              >
                                Query
                              </button>
                            </>
                          )}
                          {item.decision === "Approved" && <Check size={14} className="text-electric-emerald self-center" />}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <BillPreview item={selected.items[lineIdx]} month={selected.month} />

              {selected.queries.length > 0 && (
                <div className="mt-4">
                  <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mb-2">Queries ({selected.queries.length})</h4>
                  <ul className="space-y-2">
                    {selected.queries.map((q) => (
                      <li key={q.id} className="border border-white/10 rounded-md p-2 text-xs">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-white-text">{q.item}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] border ${q.status === "Open" ? STATUS_STYLE.Pending : STATUS_STYLE.Approved}`}>
                            {q.status}
                          </span>
                        </div>
                        {editingQueryId === q.id ? (
                          <div className="flex gap-2">
                            <input
                              value={editText}
                              onChange={(e) => setEditText(e.target.value)}
                              className="flex-1 bg-midnight border border-white/10 rounded-md px-2 py-1 text-xs text-white-text focus:outline-none focus:border-electric-emerald"
                            />
                            <button
                              onClick={() => { if (editText.trim()) editQuery(selected, q.id, editText.trim()); setEditingQueryId(null); }}
                              className="px-2 py-1 rounded border border-white/10 text-[10px] text-electric-emerald hover:bg-white/5"
                            >
                              Save
                            </button>
                            <button onClick={() => setEditingQueryId(null)} className="px-2 py-1 rounded border border-white/10 text-[10px] text-soft-glass hover:bg-white/5">
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <p className="text-soft-glass">{q.message}</p>
                        )}
                        {q.status === "Open" && !decided && editingQueryId !== q.id && (
                          <div className="flex gap-2 mt-2">
                            <button
                              onClick={() => { setEditingQueryId(q.id); setEditText(q.message); }}
                              className="px-2 py-1 rounded border border-white/10 text-[10px] text-soft-glass hover:text-electric-emerald hover:bg-white/5"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => withdrawQuery(selected, q.id)}
                              className="px-2 py-1 rounded border border-white/10 text-[10px] text-soft-glass hover:text-warm-copper hover:bg-white/5"
                            >
                              Withdraw
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-white/10 bg-forest-shadow/20 space-y-4">
              {decided ? (
                <p className="text-xs text-soft-glass">
                  Decision recorded. See the entry in <span className="text-white-text">History</span>.
                </p>
              ) : (
                <>
                  <div>
                    <label className="text-[11px] text-soft-glass mb-1 block">
                      {queryIdx !== null ? `Query to property about ${selected.items[queryIdx].name}` : "Comment to property"}
                    </label>
                    <input
                      type="text"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Enter reason or notes..."
                      className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-xs focus:outline-none focus:border-electric-emerald text-white-text"
                    />
                  </div>

                  {queryIdx !== null ? (
                    <div className="flex gap-3">
                      <button
                        onClick={sendQuery}
                        disabled={!comment.trim()}
                        className="px-4 py-2 rounded-md bg-sunset-gold text-midnight font-bold text-xs disabled:opacity-40"
                      >
                        Send query
                      </button>
                      <button
                        onClick={() => { setQueryIdx(null); setComment(""); }}
                        className="px-4 py-2 rounded-md border border-white/20 text-xs font-medium hover:bg-white/5 transition"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex gap-3">
                        <button
                          onClick={() => { finalise(selected, "Approved", "All lines verified."); setComment(""); }}
                          disabled={!canApprove}
                          className="flex items-center gap-2 px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Check size={14} /> Approve submission
                        </button>
                        <button
                          onClick={() => { finalise(selected, "Returned", comment.trim()); setComment(""); }}
                          disabled={!comment.trim()}
                          className="flex items-center gap-2 px-4 py-2 rounded-md border border-white/20 text-xs font-medium hover:bg-white/5 transition disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <RotateCcw size={14} /> Return for correction
                        </button>
                      </div>
                      {!canApprove && (
                        <p className="text-[11px] text-soft-glass">
                          To approve: approve every flagged line and resolve open queries. To return: write a reason above.
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="col-span-7 glass-panel rounded-xl flex items-center justify-center text-soft-glass text-sm p-8">
            No submissions available.
          </div>
        )}
>>>>>>> feature/r4-verifier
      </div>
    </>
  );
}