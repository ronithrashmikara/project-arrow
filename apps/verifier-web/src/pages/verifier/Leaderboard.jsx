import React, { useEffect, useMemo, useState } from "react";
import { Leaf, Trophy, Medal, RefreshCw, EyeOff } from "lucide-react";
import EditableList, { makeCrud } from "../../components/EditableList";
import { api } from "../../api";

const INITIAL_SCORING = [
  { id: 1, text: "Emissions per guest night: total kg CO₂e from the GHG engine divided by guest nights." },
  { id: 2, text: "Normalise the score for occupancy and weather." },
  { id: 3, text: "Rank hotels only against similar hotels in the same peer group." },
];

const INITIAL_PRIVACY = [
  { id: 1, text: "Verifiers and admins see hotel names. Owners never do." },
  { id: 2, text: "An owner sees only their own rank, for example “3 of 8”." },
  { id: 3, text: "Owners see other hotels as “Anonymous hotel”, never by name or district." },
  { id: 4, text: "Self-declared data is labelled and cannot lift a hotel into Gold." },
];

const rankIcon = (rank) => {
  if (rank === 1) return <Trophy className="text-sunset-gold" size={18} />;
  if (rank === 2) return <Medal className="text-soft-glass" size={18} />;
  if (rank === 3) return <Medal className="text-warm-copper" size={18} />;
  return <span className="text-soft-glass text-xs font-mono">{rank}</span>;
};

const th = "p-4 font-medium";
const thead =
  "text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50";

export default function Leaderboard() {
  const [scoring, setScoring] = useState(INITIAL_SCORING);
  const [privacy, setPrivacy] = useState(INITIAL_PRIVACY);
  const scoringCrud = makeCrud(setScoring);
  const privacyCrud = makeCrud(setPrivacy);

  const [view, setView] = useState("verifier"); // verifier | owner
  const [board, setBoard] = useState(null);
  const [connected, setConnected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async (v = view) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getLeaderboard(v);
      setConnected(Boolean(res.connected));
      setBoard(res.groups || {});
    } catch (e) {
      setError(e.message || "Failed to load leaderboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const groups = useMemo(() => (board ? Object.values(board) : []), [board]);

  return (
    <div className="max-w-5xl mx-auto w-full space-y-8">
      <div className="flex justify-between items-end gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
            <Leaf className="text-electric-emerald" size={24} /> Leaderboard
          </h2>
          <p className="text-soft-glass text-sm">
            Normalised kg CO₂e per guest night, grouped by category &amp; size band. Groups with fewer than 5
            properties are suppressed.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-white/10 overflow-hidden text-xs">
            <button
              onClick={() => setView("verifier")}
              className={`px-3 py-1.5 ${
                view === "verifier"
                  ? "bg-electric-emerald text-midnight font-bold"
                  : "text-soft-glass hover:bg-white/5"
              }`}
            >
              Verifier view
            </button>
            <button
              onClick={() => setView("owner")}
              className={`px-3 py-1.5 ${
                view === "owner"
                  ? "bg-electric-emerald text-midnight font-bold"
                  : "text-soft-glass hover:bg-white/5"
              }`}
            >
              Owner preview
            </button>
          </div>
          <button
            onClick={() => load()}
            disabled={loading}
            className="px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition flex items-center gap-2 disabled:opacity-40"
          >
            <RefreshCw size={14} /> {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl p-3 border border-warm-copper/30 bg-warm-copper/10 text-xs text-warm-copper">
          {error}
        </div>
      )}

      {connected === false && (
        <div className="glass-panel rounded-xl p-4 border border-sunset-gold/30 text-xs text-soft-glass">
          <p className="text-sunset-gold font-semibold mb-1">Database not connected</p>
          <p>
            Set <span className="font-mono text-white-text">DATABASE_URL</span> in{" "}
            <span className="font-mono text-white-text">services/verifier-api</span> to load real leaderboard
            data from the team PostgreSQL schema (properties + verified emission_results).
          </p>
        </div>
      )}

      {loading ? (
        <div className="glass-panel rounded-xl p-8 text-center text-soft-glass text-sm">Loading…</div>
      ) : !board || groups.length === 0 ? (
        <div className="glass-panel rounded-xl p-8 text-center text-soft-glass text-sm">
          No leaderboard data yet.
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={`${g.category}|${g.size_band}`} className="glass-panel rounded-xl overflow-hidden">
              <div className="p-4 border-b border-white/10 bg-forest-shadow/30 flex justify-between items-center">
                <div>
                  <h3 className="text-white-text font-semibold text-sm">
                    {g.category} · {g.size_band}
                  </h3>
                  <p className="text-[11px] text-soft-glass">
                    {g.count} propert{g.count === 1 ? "y" : "ies"} in group
                  </p>
                </div>
                {g.suppressed && (
                  <span className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] border text-warm-copper bg-warm-copper/10 border-warm-copper/20">
                    <EyeOff size={12} /> Suppressed
                  </span>
                )}
              </div>

              {g.suppressed ? (
                <div className="p-6 text-center text-xs text-soft-glass">
                  <p className="text-warm-copper font-medium mb-1">Group hidden for privacy</p>
                  <p>{g.note || "Fewer than 5 properties in this group."}</p>
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className={thead}>
                    <tr>
                      <th className={`${th} w-16 text-center`}>Rank</th>
                      <th className={th}>
                        {view === "verifier" ? "Hotel (verifier view)" : "Property (anonymous)"}
                      </th>
                      <th className={th}>Normalised intensity</th>
                      <th className={th}>kg CO₂e / guest night</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.entries.map((e) => (
                      <tr
                        key={e.property_id}
                        className="border-b border-white/5 hover:bg-white/5 transition-colors text-xs"
                      >
                        <td className="p-4">
                          <div className="flex justify-center">{rankIcon(e.rank)}</div>
                        </td>
                        <td className="p-4 font-medium text-white-text text-sm">
                          {view === "verifier" ? e.hotel_name || e.pseudonym : e.pseudonym}
                        </td>
                        <td className="p-4 text-soft-glass">{e.normalised_intensity ?? "—"}</td>
                        <td className="p-4 text-white-text">
                          {e.normalised_intensity?.toFixed(2) ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Editable rules */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        <div className="glass-panel rounded-xl p-5">
          <h3 className="text-white-text font-semibold text-sm mb-1">Scoring rules</h3>
          <p className="text-[11px] text-soft-glass mb-3">How the leaderboard score is calculated.</p>
          <EditableList
            items={scoring}
            {...scoringCrud}
            placeholder="Add a scoring rule..."
            renderBullet={(it, i) => (
              <span className="text-electric-emerald font-bold w-4 shrink-0">{i + 1}.</span>
            )}
          />
        </div>

        <div className="glass-panel rounded-xl p-5">
          <h3 className="text-white-text font-semibold text-sm mb-1">Privacy rules</h3>
          <p className="text-[11px] text-soft-glass mb-3">Who can see what.</p>
          <EditableList items={privacy} {...privacyCrud} placeholder="Add a privacy rule..." />
        </div>
      </div>
    </div>
  );
}