import React, { useState } from "react";
import { History as HistoryIcon, Plus, X, Save } from "lucide-react";
import { useVerifier } from "../../context/VerifierContext";

const actionStyle = (action) => {
  if (action.startsWith("Returned")) return "text-warm-copper bg-warm-copper/10 border-warm-copper/20";
  if (action.startsWith("Query")) return "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20";
  if (action.startsWith("Manual")) return "text-white-text bg-white/10 border-white/20";
  return "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20";
};

export default function History() {
  const { auditLog, submissions, addNote } = useVerifier();
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [subId, setSubId] = useState(submissions[0]?.id || "");
  const [notes, setNotes] = useState("");

  // READ with search
  const q = search.trim().toLowerCase();
  const visible = auditLog.filter(
    (e) => !q || [e.property, e.month, e.action, e.notes].some((v) => (v || "").toLowerCase().includes(q))
  );

  // CREATE (append a new note)
  const handleSave = (e) => {
    e.preventDefault();
    if (!notes.trim()) return;
    addNote(subId, notes.trim());
    setNotes("");
    setIsModalOpen(false);
  };

  return (
    <div className="max-w-5xl mx-auto w-full relative">
      <div className="flex justify-between items-end mb-6">
        <div>
          <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
            <HistoryIcon className="text-electric-emerald" size={24} /> Verification audit trail
          </h2>
          <p className="text-soft-glass text-sm max-w-xl">
            Append-only. You can add notes, but entries can never be edited or deleted, so to correct a mistake you add a
            new note. Each entry is linked to the one before it with a SHA-256 hash.
          </p>
        </div>
        <button
          onClick={() => setIsModalOpen(true)}
          className="bg-electric-emerald text-midnight font-bold px-4 py-2 rounded-lg text-sm hover:bg-luminous-mint transition flex items-center gap-2"
        >
          <Plus size={16} /> Add note
        </button>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by property, month, action or note..."
        className="w-full mb-4 bg-midnight border border-white/10 rounded-lg px-4 py-2 text-sm text-white-text focus:outline-none focus:border-electric-emerald placeholder-soft-glass/50"
      />

      <div className="glass-panel rounded-xl overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50">
            <tr>
              <th className="p-4 font-medium">Time</th>
              <th className="p-4 font-medium">Property</th>
              <th className="p-4 font-medium">Month</th>
              <th className="p-4 font-medium">Action</th>
              <th className="p-4 font-medium">Notes</th>
              <th className="p-4 font-medium">Entry hash</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((e) => (
              <tr key={e.id} className="border-b border-white/5 hover:bg-white/5 transition-colors text-xs">
                <td className="p-4 text-soft-glass whitespace-nowrap">{new Date(e.time).toLocaleString()}</td>
                <td className="p-4 font-medium text-white-text">{e.property}</td>
                <td className="p-4 text-soft-glass">{e.month}</td>
                <td className="p-4">
                  <span className={`px-2.5 py-1 rounded-full text-[10px] border whitespace-nowrap ${actionStyle(e.action)}`}>{e.action}</span>
                </td>
                <td className="p-4 text-soft-glass max-w-[240px]">{e.notes || "—"}</td>
                <td className="p-4 font-mono text-[10px] text-soft-glass" title={e.hash || "Older entry, not chained"}>
                  {e.hash ? e.hash.slice(0, 10) + "…" : "—"}
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-soft-glass text-xs">No entries match your search.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-midnight/80 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-md rounded-xl p-6 shadow-2xl border border-white/20">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-white-text">Add audit note</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-soft-glass hover:text-white"><X size={18} /></button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="text-xs text-soft-glass block mb-1">Submission</label>
                <select
                  value={subId}
                  onChange={(e) => setSubId(e.target.value)}
                  className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-sm text-white-text focus:border-electric-emerald outline-none"
                >
                  {submissions.map((s) => (
                    <option key={s.id} value={s.id}>{s.id} · {s.property} · {s.month}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-soft-glass block mb-1">Note</label>
                <textarea
                  required
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-sm text-white-text focus:border-electric-emerald outline-none resize-none"
                />
              </div>
              <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-white/10">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded-md border border-white/10 text-sm text-soft-glass hover:bg-white/5">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-sm hover:bg-luminous-mint flex items-center gap-2">
                  <Save size={16} /> Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}