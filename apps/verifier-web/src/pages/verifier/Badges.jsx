import React, { useState } from "react";
import { Award, Crown, Leaf, CheckCircle2, RefreshCw } from "lucide-react";
import EditableList, { makeCrud } from "../../components/EditableList";
import { api } from "../../api";

const TIERS = [
  {
    tier: "Platinum",
    icon: <Crown size={32} className="text-luminous-mint" />,
    color: "border-luminous-mint/50",
    bgColor: "bg-luminous-mint/10",
    textColor: "text-luminous-mint",
  },
  {
    tier: "Gold",
    icon: <Award size={32} className="text-sunset-gold" />,
    color: "border-sunset-gold/50",
    bgColor: "bg-sunset-gold/10",
    textColor: "text-sunset-gold",
  },
  {
    tier: "Bronze",
    icon: <Leaf size={32} className="text-warm-copper" />,
    color: "border-warm-copper/50",
    bgColor: "bg-warm-copper/10",
    textColor: "text-warm-copper",
  },
];

const INITIAL = {
  Platinum: [
    { id: 1, text: "100% data completeness for 12 months" },
    { id: 2, text: "Top 3 in peer group ranking for 6 months" },
    { id: 3, text: "Zero unresolved flags, zero anomalies" },
    { id: 4, text: "100% of values Verified or Evidence-backed" },
    { id: 5, text: "Independent third-party audit passed" },
  ],
  Gold: [
    { id: 6, text: "100% data completeness for 6 months" },
    { id: 7, text: "Better than 80% of hotels in the peer group" },
    { id: 8, text: "No unresolved flags, max 1 resolved anomaly" },
    { id: 9, text: "At least 90% of values Verified or Evidence-backed" },
  ],
  Bronze: [
    { id: 10, text: "At least 90% data completeness" },
    { id: 11, text: "Monthly submissions made on time" },
    { id: 12, text: "Max 3 resolved anomalies" },
  ],
};

export default function Badges() {
  const [criteria, setCriteria] = useState(INITIAL);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    data_completeness: 1,
    peer_rank_percentile: 0.85,
    unresolved_flags: 0,
    resolved_anomalies: 1,
    months_complete: 6,
    verified_backed_ratio: 0.95,
    third_party_audit_passed: false,
    on_time_submissions: true,
  });

  const handlersFor = (tier) =>
    makeCrud((updater) =>
      setCriteria((c) => ({
        ...c,
        [tier]: typeof updater === "function" ? updater(c[tier]) : updater,
      }))
    );

  const evaluate = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api.evaluateCertification({
        ...form,
        data_completeness: Number(form.data_completeness),
        peer_rank_percentile: Number(form.peer_rank_percentile),
        unresolved_flags: Number(form.unresolved_flags),
        resolved_anomalies: Number(form.resolved_anomalies),
        months_complete: Number(form.months_complete),
        verified_backed_ratio: Number(form.verified_backed_ratio),
      });
      setResult(res);
    } catch (e) {
      setError(e.message || "Failed to evaluate certification");
    } finally {
      setBusy(false);
    }
  };

  const tierStyle = (tier) => {
    if (tier === "platinum") return "text-luminous-mint border-luminous-mint/40 bg-luminous-mint/10";
    if (tier === "gold") return "text-sunset-gold border-sunset-gold/40 bg-sunset-gold/10";
    if (tier === "bronze") return "text-warm-copper border-warm-copper/40 bg-warm-copper/10";
    return "text-soft-glass border-white/10 bg-white/5";
  };

  return (
    <div className="max-w-5xl mx-auto w-full">
      <div className="mb-8">
        <h2 className="text-2xl font-bold text-white-text mb-2">Green Certification Levels</h2>
        <p className="text-soft-glass text-sm max-w-2xl">
          Platinum, Gold, and Bronze are the three fixed certification levels. You can add, edit, or delete
          the requirements under each level. A level is automatically calculated from verified data using these rules.
        </p>
      </div>

      {/* Evaluate certification */}
      <div className="glass-panel rounded-xl p-5 mb-8">
        <h3 className="text-white-text font-semibold text-sm mb-3">Evaluate certification</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-soft-glass">Data completeness (0–1)</span>
            <input type="number" step="0.05" min="0" max="1"
              value={form.data_completeness}
              onChange={(e) => setForm({ ...form, data_completeness: e.target.value })}
              className="bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-white-text" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-soft-glass">Peer rank percentile (0–1)</span>
            <input type="number" step="0.01" min="0" max="1"
              value={form.peer_rank_percentile}
              onChange={(e) => setForm({ ...form, peer_rank_percentile: e.target.value })}
              className="bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-white-text" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-soft-glass">Unresolved flags</span>
            <input type="number" min="0"
              value={form.unresolved_flags}
              onChange={(e) => setForm({ ...form, unresolved_flags: e.target.value })}
              className="bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-white-text" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-soft-glass">Resolved anomalies</span>
            <input type="number" min="0"
              value={form.resolved_anomalies}
              onChange={(e) => setForm({ ...form, resolved_anomalies: e.target.value })}
              className="bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-white-text" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-soft-glass">Months complete</span>
            <input type="number" min="0"
              value={form.months_complete}
              onChange={(e) => setForm({ ...form, months_complete: e.target.value })}
              className="bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-white-text" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-soft-glass">Verified-backed ratio (0–1)</span>
            <input type="number" step="0.05" min="0" max="1"
              value={form.verified_backed_ratio}
              onChange={(e) => setForm({ ...form, verified_backed_ratio: e.target.value })}
              className="bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-white-text" />
          </label>
          <label className="flex items-center gap-2 mt-5">
            <input type="checkbox"
              checked={form.third_party_audit_passed}
              onChange={(e) => setForm({ ...form, third_party_audit_passed: e.target.checked })} />
            <span className="text-soft-glass">Third-party audit passed</span>
          </label>
          <label className="flex items-center gap-2 mt-5">
            <input type="checkbox"
              checked={form.on_time_submissions}
              onChange={(e) => setForm({ ...form, on_time_submissions: e.target.checked })} />
            <span className="text-soft-glass">On-time submissions</span>
          </label>
        </div>
        <div className="flex items-center gap-3 mt-4">
          <button onClick={evaluate} disabled={busy}
            className="px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition flex items-center gap-2 disabled:opacity-40">
            <RefreshCw size={14} /> {busy ? "Evaluating…" : "Evaluate"}
          </button>
          {error && <span className="text-xs text-warm-copper">{error}</span>}
        </div>

        {result && (
          <div className={`mt-4 rounded-lg border p-4 text-xs ${tierStyle(result.tier)}`}>
            <p className="font-bold text-sm mb-1">
              Result: {result.label}
            </p>
            <ul className="list-disc ml-5 space-y-0.5">
              {(result.reasons || []).map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          </div>
        )}
      </div>

      {/* Criteria cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
        {TIERS.map((t) => {
          const h = handlersFor(t.tier);
          return (
            <div key={t.tier} className={`glass-panel p-6 rounded-xl border ${t.color} relative overflow-hidden`}>
              <div className={`absolute -top-10 -right-10 w-32 h-32 rounded-full blur-3xl opacity-20 ${t.bgColor}`}></div>

              <div className="flex items-start justify-between mb-6 relative z-10">
                <div>
                  <h3 className={`text-xl font-bold ${t.textColor} mb-1`}>{t.tier}</h3>
                  <p className="text-xs text-soft-glass">Annual certification</p>
                </div>
                <div className={`p-3 rounded-xl border ${t.color} ${t.bgColor}`}>{t.icon}</div>
              </div>

              <div className="relative z-10">
                <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-3">Requirements</h4>
                <EditableList
                  items={criteria[t.tier]}
                  onAdd={h.onAdd}
                  onUpdate={h.onUpdate}
                  onDelete={h.onDelete}
                  placeholder="Add a requirement..."
                  renderBullet={() => (
                    <CheckCircle2 size={14} className={`mt-0.5 shrink-0 ${t.textColor}`} />
                  )}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}