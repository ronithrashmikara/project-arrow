import React, { useMemo, useState } from "react";
import { Leaf, Trophy, Medal } from "lucide-react";
import EditableList, { makeCrud } from "../../components/EditableList";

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

// Example data. Real values come from the GHG engine and the database.
const HOTELS = [
  { id: "H1", name: "Heritance Kandalama", district: "Matale", score: 14.2, trust: "Verified", tier: "Gold" },
  { id: "H2", name: "Cinnamon Grand", district: "Colombo", score: 15.1, trust: "Evidence-backed", tier: "Gold" },
  { id: "H3", name: "Jetwing Lighthouse", district: "Galle", score: 16.8, trust: "Verified", tier: "Silver" },
  { id: "H4", name: "Amaya Lake", district: "Polonnaruwa", score: 17.5, trust: "Self-declared", tier: "Silver" },
  { id: "H5", name: "Cape Weligama", district: "Matara", score: 19.0, trust: "Verified", tier: "Silver" },
  { id: "H6", name: "Kandy Hills Resort", district: "Kandy", score: 20.3, trust: "Evidence-backed", tier: "Bronze" },
  { id: "H7", name: "Bentota Beach Hotel", district: "Galle", score: 22.8, trust: "Evidence-backed", tier: "Bronze" },
  { id: "H8", name: "Ella Rock Lodge", district: "Badulla", score: 25.4, trust: "Self-declared", tier: "Bronze" },
];

// Inline styles (previously from constants/styles)
const TIER_STYLE = {
  Gold: "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
  Silver: "text-white-text bg-white/10 border-white/20",
  Bronze: "text-warm-copper bg-warm-copper/10 border-warm-copper/20",
};

// Inline TrustChip component (previously from components/ui/Chip)
const TrustChip = ({ trust }) => {
  const styles = {
    Verified: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
    "Evidence-backed": "text-misty-teal bg-misty-teal/10 border-misty-teal/20",
    "Self-declared": "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
  };
  return (
    <span className={`px-2 py-0.5 rounded-full text-[9px] border ${styles[trust] || styles["Self-declared"]}`}>
      {trust}
    </span>
  );
};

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

  // Lower score is better
  const ranked = useMemo(() => [...HOTELS].sort((a, b) => a.score - b.score), []);

  return (
    <div className="max-w-5xl mx-auto w-full space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
          <Leaf className="text-electric-emerald" size={24} /> Leaderboard
        </h2>
        <p className="text-soft-glass text-sm">
          Private leaderboard: how hotels are ranked, and what each role can see.
        </p>
      </div>

      {/* VERIFIER VIEW: names visible */}
      <div>
        <div className="mb-3">
          <h3 className="text-white-text font-semibold">All hotels (verifier view)</h3>
          <p className="text-xs text-soft-glass">
            Score = kg CO₂e per guest night, normalised for occupancy and weather. Lower is better. Example data.
          </p>
        </div>
        <div className="glass-panel rounded-xl overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className={thead}>
              <tr>
                <th className={`${th} w-16 text-center`}>Rank</th>
                <th className={th}>Hotel</th>
                <th className={th}>District</th>
                <th className={th}>Score</th>
                <th className={th}>Data trust</th>
                <th className={th}>Level</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((h, i) => (
                <tr key={h.id} className="border-b border-white/5 hover:bg-white/5 transition-colors text-xs">
                  <td className="p-4">
                    <div className="flex justify-center">{rankIcon(i + 1)}</div>
                  </td>
                  <td className="p-4 font-medium text-white-text text-sm">{h.name}</td>
                  <td className="p-4 text-soft-glass">{h.district}</td>
                  <td className="p-4 text-white-text">{h.score.toFixed(1)}</td>
                  <td className="p-4"><TrustChip trust={h.trust} /></td>
                  <td className="p-4">
                    <span className={`px-2.5 py-1 rounded-full text-[10px] border ${TIER_STYLE[h.tier]}`}>{h.tier}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
          <p className="text-[11px] text-soft-glass mb-3">Who can see what.</p>
          <EditableList items={privacy} {...privacyCrud} placeholder="Add a privacy rule..." />
        </div>
      </div>
    </div>
  );
}