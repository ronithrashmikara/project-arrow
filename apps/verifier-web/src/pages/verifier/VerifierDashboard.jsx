import React, { useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, FileText, AlertTriangle, RefreshCw } from "lucide-react";
import { api } from "../../api";

const RISK_STYLE = {
  high: "text-warm-copper bg-warm-copper/10 border-warm-copper/20",
  medium: "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
  low: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
};

const riskColor = (score) =>
  score >= 60 ? "bg-warm-copper" : score >= 30 ? "bg-sunset-gold" : "bg-electric-emerald";

const short = (h) => (h ? h.slice(0, 10) + "…" + h.slice(-6) : "");

export default function VerifierDashboard() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedSha, setSelectedSha] = useState(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [threads, setThreads] = useState([]);
  const [actionMsg, setActionMsg] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getQueue();
      const list = res.items || [];
      setItems(list);
      if (!selectedSha && list.length > 0) setSelectedSha(list[0].sha256);
    } catch (e) {
      setError(e.message || "Failed to load queue");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selected = useMemo(
    () => items.find((i) => i.sha256 === selectedSha) || null,
    [items, selectedSha]
  );

  const loadThreads = async (sha) => {
    if (!sha) return;
    try {
      setThreads(await api.getThreads(sha));
    } catch {
      setThreads([]);
    }
  };

  useEffect(() => {
    if (selectedSha) loadThreads(selectedSha);
  }, [selectedSha]);

  const logAudit = async (action, notes) => {
    if (!selected) return;
    await api.addAudit({
      entity_type: "evidence",
      entity_id: selected.sha256,
      action,
      actor_id: "verifier",
      notes,
    });
  };

  const handleApprove = async () => {
    if (!selected) return;
    setBusy(true);
    setActionMsg("");
    try {
      await logAudit("approved", comment.trim() || "Approved by verifier");
      await api.signStatement({
        sha256: selected.sha256,
        decision: "approved",
        verifier: "verifier",
        notes: comment.trim() || "",
      });
      setActionMsg("Approved and signed.");
      setComment("");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReturn = async () => {
    if (!selected || !comment.trim()) return;
    setBusy(true);
    try {
      await logAudit("returned", comment.trim());
      setActionMsg("Returned for correction.");
      setComment("");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleQuery = async () => {
    if (!selected || !comment.trim()) return;
    setBusy(true);
    try {
      const t = await api.createThread({
        evidence_sha: selected.sha256,
        subject: "Verification query",
        opened_by: "verifier",
      });
      await api.addThreadMessage(t.id, { author: "verifier", body: comment.trim() });
      await logAudit("query", comment.trim());
      setActionMsg("Query sent to property.");
      setComment("");
      await loadThreads(selected.sha256);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-end">
        <div>
          <h3 className="text-lg font-semibold text-white-text">
            Verification queue ({items.length})
          </h3>
          <p className="text-xs text-soft-glass">
            Risk-sorted by Isolation Forest + rules. Highest risk first.
          </p>
        </div>
        <button
          onClick={load}
          className="px-3 py-1.5 rounded-md border border-white/10 text-xs text-soft-glass hover:bg-white/5 flex items-center gap-1"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl p-3 border border-warm-copper/30 bg-warm-copper/10 text-xs text-warm-copper">
          {error}
        </div>
      )}

      {loading ? (
        <div className="glass-panel rounded-xl p-8 text-center text-soft-glass text-sm">Loading…</div>
      ) : items.length === 0 ? (
        <div className="glass-panel rounded-xl p-8 text-center text-soft-glass text-sm">
          No pending evidence. Upload a bill in <span className="text-white-text">Evidence check</span> first.
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-6 items-start">
          {/* Queue */}
          <div className="col-span-5 glass-panel rounded-xl overflow-hidden">
            <div className="overflow-y-auto max-h-[calc(100vh-220px)]">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50 sticky top-0">
                  <tr>
                    <th className="p-3 font-medium">File</th>
                    <th className="p-3 font-medium">Risk</th>
                    <th className="p-3 font-medium">Level</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr
                      key={it.sha256}
                      onClick={() => {
                        setSelectedSha(it.sha256);
                        setActionMsg("");
                        setComment("");
                      }}
                      className={`border-b border-white/5 cursor-pointer text-xs transition-colors ${
                        selectedSha === it.sha256 ? "bg-white/10" : "hover:bg-white/5"
                      }`}
                    >
                      <td className="p-3">
                        <div className="font-medium text-white-text truncate max-w-[160px]">
                          {it.filename || "file"}
                        </div>
                        <div className="font-mono text-[10px] text-soft-glass">{short(it.sha256)}</div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <span className="text-white-text w-8">{it.risk_score}</span>
                          <div className="w-14 h-1.5 bg-midnight rounded-full overflow-hidden">
                            <div
                              className={`h-full ${riskColor(it.risk_score || 0)}`}
                              style={{ width: `${it.risk_score || 0}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] border ${
                            RISK_STYLE[it.risk_level] || RISK_STYLE.low
                          }`}
                        >
                          {it.risk_level}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detail */}
          {selected && (
            <div className="col-span-7 glass-panel rounded-xl flex flex-col">
              <div className="p-4 border-b border-white/10 flex justify-between items-center bg-forest-shadow/30">
                <h3 className="font-semibold text-sm text-white-text truncate">
                  {selected.filename}
                </h3>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] border ${
                    RISK_STYLE[selected.risk_level]
                  }`}
                >
                  {selected.risk_level} risk
                </span>
              </div>

              <div className="p-4 space-y-4">
                <div className="text-xs text-soft-glass space-y-1">
                  <p>
                    <span className="text-white-text">SHA-256:</span>{" "}
                    <span className="font-mono break-all">{selected.sha256}</span>
                  </p>
                  {selected.phash && (
                    <p>
                      <span className="text-white-text">pHash:</span>{" "}
                      <span className="font-mono">{selected.phash}</span>
                    </p>
                  )}
                  <p>
                    <span className="text-white-text">Size:</span> {selected.size} bytes ·{" "}
                    <span className="text-white-text">Registered:</span>{" "}
                    {new Date(selected.registered_at).toLocaleString()}
                  </p>
                </div>

                <div>
                  <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mb-2">
                    Risk explanations ({selected.explanations?.length || 0})
                  </h4>
                  <ul className="space-y-1">
                    {(selected.explanations || []).map((ex, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-xs text-white-text border border-white/10 rounded-md p-2"
                      >
                        <AlertTriangle size={12} className="text-sunset-gold mt-0.5 shrink-0" />
                        <span>{ex}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {threads.length > 0 && (
                  <div>
                    <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mb-2">
                      Query threads ({threads.length})
                    </h4>
                    <ul className="space-y-2">
                      {threads.map((t) => (
                        <li key={t.id} className="border border-white/10 rounded-md p-2 text-xs">
                          <p className="text-white-text font-medium">{t.subject}</p>
                          <ul className="mt-1 space-y-1">
                            {(t.messages || []).map((m) => (
                              <li key={m.id} className="text-soft-glass">
                                <span className="text-white-text">{m.author}:</span> {m.body}
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-white/10 bg-forest-shadow/20 space-y-3">
                {actionMsg && (
                  <p className="text-xs text-electric-emerald">{actionMsg}</p>
                )}
                <div>
                  <label className="text-[11px] text-soft-glass mb-1 block">
                    Comment / query to property
                  </label>
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Enter reason, query or notes..."
                    className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-xs focus:outline-none focus:border-electric-emerald text-white-text"
                  />
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button
                    onClick={handleApprove}
                    disabled={busy}
                    className="flex items-center gap-2 px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition disabled:opacity-40"
                  >
                    <Check size={14} /> Approve & sign
                  </button>
                  <button
                    onClick={handleQuery}
                    disabled={busy || !comment.trim()}
                    className="flex items-center gap-2 px-4 py-2 rounded-md bg-sunset-gold text-midnight font-bold text-xs disabled:opacity-40"
                  >
                    <FileText size={14} /> Send query
                  </button>
                  <button
                    onClick={handleReturn}
                    disabled={busy || !comment.trim()}
                    className="flex items-center gap-2 px-4 py-2 rounded-md border border-white/20 text-xs font-medium hover:bg-white/5 transition disabled:opacity-40"
                  >
                    <RotateCcw size={14} /> Return for correction
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}