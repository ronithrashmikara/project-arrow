import React, { useEffect, useMemo, useState } from "react";
import { History as HistoryIcon, Plus, X, Save, RefreshCw } from "lucide-react";
import { api } from "../../api";

const actionStyle = (action = "") => {
  const a = action.toLowerCase();
  if (a.startsWith("return")) return "text-warm-copper bg-warm-copper/10 border-warm-copper/20";
  if (a.startsWith("query")) return "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20";
  if (a.startsWith("manual")) return "text-white-text bg-white/10 border-white/20";
  return "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20";
};

export default function History() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [entityId, setEntityId] = useState("");
  const [entityType, setEntityType] = useState("evidence");
  const [action, setAction] = useState("manual_note");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setEntries(await api.getAudit());
    } catch (e) {
      setError(e.message || "Failed to load audit trail");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) =>
      [e.entity_type, e.entity_id, e.action, e.actor_id, e.notes]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [entries, search]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!notes.trim() || !entityId.trim()) return;
    setBusy(true);
    try {
      await api.addAudit({
        entity_type: entityType,
        entity_id: entityId.trim(),
        action,
        actor_id: "verifier",
        notes: notes.trim(),
      });
      setNotes("");
      setEntityId("");
      setIsModalOpen(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full relative">
      <div className="flex justify-between items-end mb-6">
        <div>
          <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
            <HistoryIcon className="text-electric-emerald" size={24} /> Verification audit trail
          </h2>
          <p className="text-soft-glass text-sm max-w-xl">
            Append-only. You can add notes, but entries can never be edited or deleted. Each entry is stored
            in the verifier store and mirrored to the database audit log.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={load}
            className="px-3 py-2 rounded-lg border border-white/10 text-xs text-soft-glass hover:bg-white/5 flex items-center gap-1"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          <button
            onClick={() => setIsModalOpen(true)}
            className="bg-electric-emerald text-midnight font-bold px-4 py-2 rounded-lg text-sm hover:bg-luminous-mint transition flex items-center gap-2"
          >
            <Plus size={16} /> Add note
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl p-3 border border-warm-copper/30 bg-warm-copper/10 text-xs text-warm-copper">
          {error}
        </div>
      )}

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by entity, action, actor or note..."
        className="w-full mb-4 bg-midnight border border-white/10 rounded-lg px-4 py-2 text-sm text-white-text focus:outline-none focus:border-electric-emerald placeholder-soft-glass/50"
      />

      <div className="glass-panel rounded-xl overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50">
            <tr>
              <th className="p-4 font-medium">Time</th>
              <th className="p-4 font-medium">Entity</th>
              <th className="p-4 font-medium">ID</th>
              <th className="p-4 font-medium">Action</th>
              <th className="p-4 font-medium">Actor</th>
              <th className="p-4 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-soft-glass text-xs">Loading…</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-soft-glass text-xs">
                  No audit entries yet. Approve/query in the Queue or add a note.
                </td>
              </tr>
            ) : (
              filtered.map((e) => (
                <tr key={e.id} className="border-b border-white/5 hover:bg-white/5 transition-colors text-xs">
                  <td className="p-4 text-soft-glass whitespace-nowrap">
                    {e.created_at ? new Date(e.created_at).toLocaleString() : "—"}
                  </td>
                  <td className="p-4 text-soft-glass">{e.entity_type}</td>
                  <td className="p-4 font-mono text-[10px] text-soft-glass max-w-[140px] truncate" title={e.entity_id}>
                    {e.entity_id}
                  </td>
                  <td className="p-4">
                    <span className={`px-2.5 py-1 rounded-full text-[10px] border whitespace-nowrap ${actionStyle(e.action)}`}>
                      {e.action}
                    </span>
                  </td>
                  <td className="p-4 text-soft-glass">{e.actor_id}</td>
                  <td className="p-4 text-soft-glass max-w-[260px]">{e.notes || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-midnight/80 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-md rounded-xl p-6 shadow-2xl border border-white/20">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-white-text">Add audit note</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-soft-glass hover:text-white">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="text-xs text-soft-glass block mb-1">Entity type</label>
                <select
                  value={entityType}
                  onChange={(e) => setEntityType(e.target.value)}
                  className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-sm text-white-text focus:border-electric-emerald outline-none"
                >
                  <option value="evidence">evidence</option>
                  <option value="batch">batch</option>
                  <option value="statement">statement</option>
                  <option value="checklist">checklist</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-soft-glass block mb-1">Entity ID (SHA-256 / batch_id / statement id)</label>
                <input
                  value={entityId}
                  onChange={(e) => setEntityId(e.target.value)}
                  className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-sm text-white-text focus:border-electric-emerald outline-none"
                  placeholder="e.g. sha256 or statement id"
                />
              </div>
              <div>
                <label className="text-xs text-soft-glass block mb-1">Action</label>
                <select
                  value={action}
                  onChange={(e) => setAction(e.target.value)}
                  className="w-full bg-midnight border border-white/10 rounded-md px-3 py-2 text-sm text-white-text focus:border-electric-emerald outline-none"
                >
                  <option value="manual_note">manual_note</option>
                  <option value="approved">approved</option>
                  <option value="returned">returned</option>
                  <option value="query">query</option>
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
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-md border border-white/10 text-sm text-soft-glass hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-sm hover:bg-luminous-mint flex items-center gap-2 disabled:opacity-40"
                >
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