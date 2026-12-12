import React, { useState } from "react";
import { Award, Crown, Leaf, CheckCircle2 } from "lucide-react";
import EditableList, { makeCrud } from "../../components/EditableList";

// Project Arrow Green Certification has exactly three levels (fixed).
// The requirements under each level can be added, edited and deleted.
// Starting criteria are DRAFT: confirm with supervisor and client.
const TIERS = [
  { 
    tier: "Platinum", 
    icon: <Crown size={32} className="text-luminous-mint" />, 
    color: "border-luminous-mint/50", 
    bgColor: "bg-luminous-mint/10", 
    textColor: "text-luminous-mint" 
  },
  { 
    tier: "Gold", 
    icon: <Award size={32} className="text-sunset-gold" />, 
    color: "border-sunset-gold/50", 
    bgColor: "bg-sunset-gold/10", 
    textColor: "text-sunset-gold" 
  },
  { 
    tier: "Bronze", 
    icon: <Leaf size={32} className="text-warm-copper" />, 
    color: "border-warm-copper/50", 
    bgColor: "bg-warm-copper/10", 
    textColor: "text-warm-copper" 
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

  const handlersFor = (tier) =>
    makeCrud((updater) =>
      setCriteria((c) => ({
        ...c,
        [tier]: typeof updater === "function" ? updater(c[tier]) : updater,
      }))
    );

  return (
    <div className="max-w-5xl mx-auto w-full">
      <div className="mb-8">
        <h2 className="text-2xl font-bold text-white-text mb-2">Green Certification Levels</h2>
        <p className="text-soft-glass text-sm max-w-2xl">
          Platinum, Gold, and Bronze are the three fixed certification levels. You can add, edit, or delete 
          the requirements under each level. A level is automatically calculated from verified data using these rules.
        </p>
      </div>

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