import React, { useMemo, useState } from "react";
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

// Demo entries (in production these come from the GHG engine + database).
const DEMO_ENTRIES = [
  { property_id: "H1", pseudonym: "Hotel A", category: "Star Class", size_band: "Large", emissions_kg: 142000, guest_nights: 10000, occupancy: 0.72, weather_factor: 1.0 },
  { property_id: "H2", pseudonym: "Hotel B", category: "Star Class", size_band: "Large", emissions_kg: 151000, guest_nights: 10000, occupancy: 0.68, weather_factor: 1.0 },
  { property_id: "H3", pseudonym: "Hotel C", category: "Star Class", size_band: "Large", emissions_kg: 168000, guest_nights: 10000, occupancy: 0.75, weather_factor: 1.0 },
  { property_id: "H4", pseudonym: "Hotel D", category: "Star Class", size_band: "Large", emissions_kg: 175000, guest_nights: 10000, occupancy: 0.70, weather_factor: 1.0 },
  { property_id: "H5", pseudonym: "Hotel E", category: "Star Class", size_band: "Large", emissions_kg: 190000, guest_nights: 10000, occupancy: 0.65, weather_factor: 1.0 },
  { property_id: "B1", pseudonym: "Boutique 1", category: "Boutique", size_band: "Small", emissions_kg: 12000, guest_nights: 1200, occupancy: 0.6 },
  { property_id: "B2", pseudonym: "Boutique 2", category: "Boutique", size_band: "Small", emissions_kg: 13500, guest_nights: 1200, occupancy: 0.58 },
];

const rankIcon = (rank) => {
  if (rank === 1) return <Trophy className="text-sunset-gold" size={18} />;
  if (rank === 2) return <Medal className="text-soft-glass" size={18} />;
  if (rank === 3) return <Medal className="text-warm-copper" size={18} />;
  return <span className="text-soft-glass text-xs font-mono">{rank}</span>;
};

const th = "p-4 font-medium";
const thead = "text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50";

export default function Leaderboard() {
  const [scoring, setScoring] = useState(INITIAL_SCORING);
  const [privacy, setPrivacy] = useState(INITIAL_PRIVACY);
  const scoringCrud = makeCrud(setScoring);
  const privacyCrud = makeCrud(setPrivacy);

  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const compute = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.computeLeaderboard(DEMO_ENTRIES);
      setBoard(res);
    } catch (e) {
      setError(e.message || "Failed to compute leaderboard");
    } finally {
      setLoading(false);
    }
  };

  const groups = useMemo(() => {
    if (!board) return [];
    return Object.values(board);
  }, [board]);

  return (
    <div className="max-w-5xl mx-auto w-full space-y-8">
      <div className="flex justify-between items-end">
        <div>
          <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
            <Leaf className="text-electric-emerald" size={24} /> Leaderboard
          </h2>
          <p className="text-soft-glass text-sm">
            Private leaderboard: normalised kg CO₂e per guest night, grouped by category &amp; size band.
            Groups with fewer than 5 properties are suppressed.
          </p>
        </div>
        <button
          onClick={compute}
          disabled={loading}
          className="px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition flex items-center gap-2 disabled:opacity-40"
        >
          <RefreshCw size={14} /> {loading ? "Computing…" : "Compute leaderboard"}
        </button>
      </div>

      {error && (
        <div className="rounded-xl p-3 border border-warm-copper/30 bg-warm-copper/10 text-xs text-warm-copper">
          {error}
        </div>
      )}

      {!board ? (
        <div className="glass-panel rounded-xl p-8 text-center text-soft-glass text-sm">
          Click <span className="text-white-text">Compute leaderboard</span> to call{" "}
          <span className="font-mono">POST /leaderboard/compute</span> with demo entries.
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
                      <th className={th}>Property (pseudonym)</th>
                      <th className={th}>Normalised intensity</th>
                      <th className={th}>kg CO₂e / guest night</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.entries.map((e) => (
                      <tr key={e.property_id} className="border-b border-white/5 hover:bg-white/5 transition-colors text-xs">
                        <td className="p-4">
                          <div className="flex justify-center">{rankIcon(e.rank)}</div>
                        </td>
                        <td className="p-4 font-medium text-white-text text-sm">{e.pseudonym}</td>
                        <td className="p-4 text-soft-glass">{e.normalised_intensity ?? "—"}</td>
                        <td className="p-4 text-white-text">{e.normalised_intensity?.toFixed(2) ?? "—"}</td>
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
            renderBullet={(it, i) => <span className="text-electric-emerald font-bold w-4 shrink-0">{i + 1}.</span>}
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