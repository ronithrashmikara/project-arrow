import React, { useState, useMemo } from 'react';
import {
  UtensilsCrossed,
  Trash2,
  Shirt,
  Car,
  Clock,
  Image as ImageIcon,
  X,
  Scale,
  Route,
  Leaf,
  ListChecks,
} from 'lucide-react';
import { SCOPE3_CATEGORY_LABELS, Scope3Category, Scope3Entry } from '../../types/scope3';

interface Scope3HistoryPanelProps {
  entries: Scope3Entry[];
}

type FilterCategory = 'all' | Scope3Category;

const CATEGORY_BADGE_STYLES: Record<
  Scope3Category,
  { bg: string; text: string; icon: React.ElementType; shortLabel: string }
> = {
  food: {
    bg: 'bg-brand-emerald-fresh/15 border-brand-emerald-fresh/40',
    text: 'text-brand-emerald-mint',
    icon: UtensilsCrossed,
    shortLabel: 'Food',
  },
  waste: {
    bg: 'bg-brand-gold-sunset/15 border-brand-gold-sunset/40',
    text: 'text-brand-gold-sunset',
    icon: Trash2,
    shortLabel: 'Waste',
  },
  laundry: {
    bg: 'bg-brand-teal-atmospheric/80 border-brand-teal-misty/60',
    text: 'text-brand-seaglass',
    icon: Shirt,
    shortLabel: 'Laundry',
  },
  transport: {
    bg: 'bg-brand-emerald-electric/15 border-brand-emerald-electric/40',
    text: 'text-brand-emerald-electric',
    icon: Car,
    shortLabel: 'Transport',
  },
};

const FILTER_OPTIONS: { id: FilterCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'food', label: 'Food' },
  { id: 'waste', label: 'Waste' },
  { id: 'laundry', label: 'Laundry' },
  { id: 'transport', label: 'Transport' },
];

export const Scope3HistoryPanel: React.FC<Scope3HistoryPanelProps> = ({ entries }) => {
  const [categoryFilter, setCategoryFilter] = useState<FilterCategory>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [previewEntry, setPreviewEntry] = useState<Scope3Entry | null>(null);

  const distinctMonths = useMemo(() => {
    const months = Array.from(new Set(entries.map((e) => e.period.slice(0, 7))));
    return months.sort((a, b) => b.localeCompare(a));
  }, [entries]);

  const filtered = useMemo(() => {
    return entries.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (monthFilter !== 'all' && !entry.period.startsWith(monthFilter)) return false;
      return true;
    });
  }, [entries, categoryFilter, monthFilter]);

  const totals = useMemo(() => {
    let totalKg = 0;
    let totalKm = 0;
    let totalFoodCo2e = 0;
    for (const item of filtered) {
      if (item.unit === 'kg') totalKg += item.quantity;
      if (item.unit === 'km') totalKm += item.quantity;
      if (item.estimated_co2e_kg) totalFoodCo2e += item.estimated_co2e_kg;
    }
    return { totalKg, totalKm, totalFoodCo2e };
  }, [filtered]);

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Scope 3 Activity History
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Filter recorded food purchases, waste haulage, outsourced laundry, and guest transport by category or billing month.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FILTER_OPTIONS.map((opt) => {
            const count =
              opt.id === 'all'
                ? entries.length
                : entries.filter((e) => e.category === opt.id).length;
            const active = categoryFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCategoryFilter(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                  active
                    ? 'bg-brand-emerald-electric text-brand-midnight border-brand-emerald-electric'
                    : 'bg-brand-forest-shadow/70 text-brand-seaglass border-brand-teal-mountain/50 hover:border-brand-emerald-fresh/50 hover:text-brand-white'
                }`}
              >
                {opt.label}{' '}
                <span className={active ? 'opacity-80' : 'text-brand-seaglass/60'}>
                  ({count})
                </span>
              </button>
            );
          })}

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            aria-label="Filter by billing month"
            className="px-3 py-1.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white focus:outline-none focus:border-brand-emerald-electric"
          >
            <option value="all">All Months</option>
            {distinctMonths.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Quick Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <ListChecks className="w-3.5 h-3.5 text-brand-emerald-electric" />
            <span>Matching Entries</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-white mt-1">
            {filtered.length}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <Scale className="w-3.5 h-3.5 text-brand-emerald-mint" />
            <span>Total Weight (Food / Waste / Laundry)</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-emerald-mint mt-1">
            {totals.totalKg.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <Route className="w-3.5 h-3.5 text-brand-emerald-electric" />
            <span>Guest Transport Distance</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-emerald-electric mt-1">
            {totals.totalKm.toLocaleString(undefined, { maximumFractionDigits: 2 })} km
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <Leaf className="w-3.5 h-3.5 text-brand-gold-sunset" />
            <span>Est. Food CO₂e (Draft)</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-gold-sunset mt-1">
            {totals.totalFoodCo2e.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg
          </div>
        </div>
      </div>

      {/* History Table */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-brand-teal-mountain/50 rounded-2xl bg-brand-midnight/40 space-y-2">
          <Clock className="w-8 h-8 text-brand-seaglass/40 mx-auto" />
          <p className="text-sm font-medium text-brand-white">
            No Scope 3 entries match this filter
          </p>
          <p className="text-xs text-brand-seaglass/60">
            Record a new entry above or adjust the category and month filters.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-brand-teal-mountain/50 bg-brand-midnight/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-brand-forest-shadow text-brand-seaglass border-b border-brand-teal-mountain/50">
              <tr>
                <th className="py-3 px-4 font-semibold">Period</th>
                <th className="py-3 px-4 font-semibold">Category</th>
                <th className="py-3 px-4 font-semibold">Activity & Details</th>
                <th className="py-3 px-4 font-semibold">Quantity</th>
                <th className="py-3 px-4 font-semibold">Cost / Estimate</th>
                <th className="py-3 px-4 font-semibold">Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-teal-mountain/25">
              {filtered.map((entry) => {
                const badge = CATEGORY_BADGE_STYLES[entry.category];
                const BadgeIcon = badge.icon;
                return (
                  <tr key={entry.id} className="hover:bg-brand-forest-shadow/40 transition-colors">
                    <td className="py-3 px-4 font-mono text-brand-emerald-mint whitespace-nowrap">
                      <div>{entry.period.slice(0, 7)}</div>
                      <div className="text-[10px] text-brand-seaglass/50">
                        {new Date(entry.created_at).toLocaleDateString()}
                      </div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${badge.bg} ${badge.text}`}
                      >
                        <BadgeIcon className="w-3 h-3" />
                        <span>{badge.shortLabel}</span>
                      </span>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-medium text-brand-white">{entry.display_label}</div>
                      {entry.sub_label && (
                        <div className="text-[11px] text-brand-seaglass/70">{entry.sub_label}</div>
                      )}
                      {entry.notes && (
                        <div className="text-[10px] text-brand-seaglass/50 mt-0.5 line-clamp-1">
                          {entry.notes}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4 font-mono font-bold text-brand-emerald-electric whitespace-nowrap">
                      {entry.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                      {entry.unit}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      {entry.estimated_co2e_kg != null && (
                        <div className="font-mono text-brand-gold-sunset text-[11px]">
                          ~{entry.estimated_co2e_kg.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg CO₂e
                        </div>
                      )}
                      {entry.cost_lkr != null && (
                        <div className="font-mono text-brand-seaglass/80 text-[11px]">
                          Rs. {entry.cost_lkr.toLocaleString()}
                        </div>
                      )}
                      {entry.estimated_co2e_kg == null && entry.cost_lkr == null && (
                        <span className="text-brand-seaglass/40">—</span>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      {entry.evidence ? (
                        <button
                          type="button"
                          onClick={() => setPreviewEntry(entry)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-brand-teal-atmospheric/70 border border-brand-teal-mountain text-[11px] text-brand-emerald-mint hover:border-brand-emerald-electric transition-colors"
                          title={entry.evidence.file_name}
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>Attached</span>
                        </button>
                      ) : (
                        <span className="text-brand-seaglass/40">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Evidence Photo Lightbox */}
      {previewEntry?.evidence && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setPreviewEntry(null)}
        >
          <div
            className="max-w-lg w-full bg-brand-forest-deep border border-brand-teal-mountain/60 rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-brand-teal-mountain/40">
              <div>
                <h3 className="text-sm font-bold text-brand-white">
                  {SCOPE3_CATEGORY_LABELS[previewEntry.category]} — {previewEntry.display_label}
                </h3>
                <p className="text-[11px] text-brand-seaglass/70 font-mono">
                  {previewEntry.evidence.file_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewEntry(null)}
                className="p-1.5 rounded-lg text-brand-seaglass/70 hover:text-brand-white hover:bg-brand-forest-shadow"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {previewEntry.evidence.file_url ? (
              <img
                src={previewEntry.evidence.file_url}
                alt="Scope 3 supporting evidence"
                className="max-h-80 w-full object-contain rounded-xl bg-brand-midnight border border-brand-teal-mountain/40"
              />
            ) : (
              <div className="p-6 text-center text-xs text-brand-seaglass/70 bg-brand-midnight rounded-xl">
                Photo recorded with verification hash: {previewEntry.evidence.file_hash}
              </div>
            )}

            <div className="text-[11px] text-brand-seaglass/70 flex justify-between font-mono">
              <span>
                {previewEntry.period.slice(0, 7)} • {previewEntry.quantity.toLocaleString()}{' '}
                {previewEntry.unit}
              </span>
              <span>Hash: {previewEntry.evidence.file_hash.slice(0, 12)}…</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
