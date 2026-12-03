import React, { useMemo, useState } from "react";
import { Leaf } from "lucide-react";
import EditableList, { makeCrud } from "../../components/EditableList";

const INITIAL_SCORING = [
  { id: 1, text: "Emissions per guest night: total kg CO₂e from the GHG engine divided by guest nights." },
  { id: 2, text: "Normalise the score for occupancy and weather." },
  { id: 3, text: "Rank hotels only against similar hotels in the same peer group." },
];

const INITIAL_PRIVACY = [
  { id: 1, text: "An owner sees only their own rank, for example “3 of 8”." },
  { id: 2, text: "Other hotels appear as “Anonymous hotel”, never by name or district." },
  { id: 3, text: "Self-declared data is labelled and cannot lift a hotel into Gold." },
];

// Example data for the preview. Real values come from the GHG engine.
const HOTELS = [
  { id: "H1", score: 14.2, trust: "Verified" },
  { id: "H2", score: 15.1, trust: "Evidence-backed" },
  { id: "H3", score: 16.8, trust: "Verified" },
  { id: "H4", score: 17.5, trust: "Self-declared" },
  { id: "H5", score: 19.0, trust: "Verified" },
  { id: "H6", score: 20.3, trust: "Evidence-backed" },
  { id: "H7", score: 22.8, trust: "Evidence-backed" },
  { id: "H8", score: 25.4, trust: "Self-declared" },
];

const TRUST_STYLE = {
  Verified: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
  "Evidence-backed": "text-misty-teal bg-misty-teal/10 border-misty-teal/20",
  "Self-declared": "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
};

export default function Leaderboard() {
  const [viewer, setViewer] = useState("H3");
  const [scoring, setScoring] = useState(INITIAL_SCORING);
  const [privacy, setPrivacy] = useState(INITIAL_PRIVACY);
  const scoringCrud = makeCrud(setScoring);
  const privacyCrud = makeCrud(setPrivacy);
  const ranked = useMemo(() => [...HOTELS].sort((a, b) => a.score - b.score), []);
  const myRank = ranked.findIndex((h) => h.id === viewer) + 1;

  return (
    <div className="max-w-5xl mx-auto w-full space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
          <Leaf className="text-electric-emerald" size={24} /> Leaderboard
        </h2>
        <p className="text-soft-glass text-sm">Private leaderboard: how hotels are ranked and what an owner sees.</p>
      </div>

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
          <p className="text-[11px] text-soft-glass mb-3">What owners are allowed to see.</p>
          <EditableList items={privacy} {...privacyCrud} placeholder="Add a privacy rule..." />
        </div>
      </div>

      {/* Owner preview */}
      <div>
        <div className="flex justify-between items-end mb-3">
          <div>
            <h3 className="text-white-text font-semibold">Owner view preview</h3>
            <p className="text-xs text-soft-glass">Example peer group. Lower score is better (kg CO₂e per guest night, normalised).</p>
          </div>
          <label className="text-xs text-soft-glass flex items-center gap-2">
            Preview as
            <select
              value={viewer}
              onChange={(e) => setViewer(e.target.value)}
              className="bg-midnight border border-white/10 rounded-md px-3 py-1.5 text-xs text-white-text focus:outline-none focus:border-electric-emerald"
            >
              {HOTELS.map((h) => (
                <option key={h.id} value={h.id}>Hotel {h.id}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="glass-panel rounded-xl p-5 mb-4 flex items-baseline gap-3">
          <span className="text-3xl font-bold text-electric-emerald">{myRank}</span>
          <span className="text-soft-glass text-sm">of {ranked.length} in your peer group</span>
        </div>

        <div className="glass-panel rounded-xl overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50">
              <tr>
                <th className="p-4 font-medium w-16">Rank</th>
                <th className="p-4 font-medium">Hotel</th>
                <th className="p-4 font-medium">Score</th>
                <th className="p-4 font-medium">Data trust</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((h, i) => {
                const me = h.id === viewer;
                return (
                  <tr key={h.id} className={`border-b border-white/5 text-xs ${me ? "bg-electric-emerald/10" : ""}`}>
                    <td className="p-4 text-soft-glass font-mono">{i + 1}</td>
                    <td className={`p-4 ${me ? "text-white-text font-semibold" : "text-soft-glass"}`}>
                      {me ? `You (Hotel ${h.id})` : "Anonymous hotel"}
                    </td>
                    <td className="p-4 text-white-text">{h.score.toFixed(1)}</td>
                    <td className="p-4">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] border ${TRUST_STYLE[h.trust]}`}>{h.trust}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}