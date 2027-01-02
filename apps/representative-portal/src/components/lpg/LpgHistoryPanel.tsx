import React, { useState, useMemo } from 'react';
import {
  Flame,
  Scale,
  Coins,
  ListChecks,
  Clock,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { LpgEntry } from '../../types/lpgTtvc';

interface LpgHistoryPanelProps {
  entries: LpgEntry[];
}

export const LpgHistoryPanel: React.FC<LpgHistoryPanelProps> = ({ entries }) => {
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [previewEntry, setPreviewEntry] = useState<LpgEntry | null>(null);

  const distinctMonths = useMemo(() => {
    const months = Array.from(new Set(entries.map((e) => e.period.slice(0, 7))));
    return months.sort((a, b) => b.localeCompare(a));
  }, [entries]);

  const filtered = useMemo(() => {
    if (monthFilter === 'all') return entries;
    return entries.filter((e) => e.period.startsWith(monthFilter));
  }, [entries, monthFilter]);

  const totals = useMemo(() => {
    let totalCylinders = 0;
    let totalWeightKg = 0;
    let totalCostLkr = 0;
    for (const item of filtered) {
      totalCylinders += item.cylinder_count;
      totalWeightKg += item.total_weight_kg;
      if (item.cost_lkr != null) totalCostLkr += item.cost_lkr;
    }
    return { totalCylinders, totalWeightKg, totalCostLkr };
  }, [filtered]);

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-5">
      {/* Header & Month Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              LPG Cylinder History
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Monthly summary of delivered LPG cylinders, total weight in kg, supplier costs, and receipt attachments.
          </p>
        </div>

        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          aria-label="Filter LPG history by billing month"
          className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white focus:outline-none focus:border-brand-emerald-electric"
        >
          <option value="all">All Months ({entries.length})</option>
          {distinctMonths.map((month) => (
            <option key={month} value={month}>
              {month}
            </option>
          ))}
        </select>
      </div>

      {/* Summary Totals Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <ListChecks className="w-3.5 h-3.5 text-brand-emerald-electric" />
            <span>Deliveries</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-white mt-1">
            {filtered.length}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <Flame className="w-3.5 h-3.5 text-brand-gold-sunset" />
            <span>Total Cylinders</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-gold-sunset mt-1">
            {totals.totalCylinders.toLocaleString()}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <Scale className="w-3.5 h-3.5 text-brand-emerald-mint" />
            <span>Total LPG Weight</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-emerald-mint mt-1">
            {totals.totalWeightKg.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40">
          <div className="flex items-center gap-1.5 text-[11px] text-brand-seaglass/70">
            <Coins className="w-3.5 h-3.5 text-brand-emerald-electric" />
            <span>Total Cost (LKR)</span>
          </div>
          <div className="text-lg font-bold font-mono text-brand-emerald-electric mt-1">
            Rs. {totals.totalCostLkr.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-brand-teal-mountain/50 rounded-2xl bg-brand-midnight/40 space-y-2">
          <Clock className="w-8 h-8 text-brand-seaglass/40 mx-auto" />
          <p className="text-sm font-medium text-brand-white">No LPG refill entries found</p>
          <p className="text-xs text-brand-seaglass/60">
            Record an LPG cylinder delivery above or clear the month filter.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-brand-teal-mountain/50 bg-brand-midnight/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-brand-forest-shadow text-brand-seaglass border-b border-brand-teal-mountain/50">
              <tr>
                <th className="py-3 px-4 font-semibold">Period</th>
                <th className="py-3 px-4 font-semibold">Cylinder Batch</th>
                <th className="py-3 px-4 font-semibold">Total Weight</th>
                <th className="py-3 px-4 font-semibold">Supplier & Invoice</th>
                <th className="py-3 px-4 font-semibold">Cost (LKR)</th>
                <th className="py-3 px-4 font-semibold">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-teal-mountain/25">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-brand-forest-shadow/40 transition-colors">
                  <td className="py-3 px-4 font-mono text-brand-emerald-mint whitespace-nowrap">
                    <div>{entry.period.slice(0, 7)}</div>
                    <div className="text-[10px] text-brand-seaglass/50">
                      {new Date(entry.created_at).toLocaleDateString()}
                    </div>
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono font-semibold text-brand-white">
                      {entry.cylinder_count} × {entry.cylinder_size_kg} kg
                    </div>
                    {entry.recorded_by && (
                      <div className="text-[10px] text-brand-seaglass/60">{entry.recorded_by}</div>
                    )}
                  </td>

                  <td className="py-3 px-4 font-mono font-bold text-brand-emerald-electric whitespace-nowrap">
                    {entry.total_weight_kg.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg
                  </td>

                  <td className="py-3 px-4">
                    <div className="text-brand-white font-medium">
                      {entry.supplier || 'LPG Supplier'}
                    </div>
                    {entry.invoice_ref && (
                      <div className="text-[11px] font-mono text-brand-seaglass/70">
                        Ref: {entry.invoice_ref}
                      </div>
                    )}
                    {entry.notes && (
                      <div className="text-[10px] text-brand-seaglass/50 mt-0.5 line-clamp-1">
                        {entry.notes}
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-4 font-mono text-brand-seaglass whitespace-nowrap">
                    {entry.cost_lkr != null ? `Rs. ${entry.cost_lkr.toLocaleString()}` : '—'}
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
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Receipt Photo Lightbox */}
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
                  LPG Delivery — {previewEntry.cylinder_count} × {previewEntry.cylinder_size_kg} kg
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
                alt="LPG delivery receipt evidence"
                className="max-h-80 w-full object-contain rounded-xl bg-brand-midnight border border-brand-teal-mountain/40"
              />
            ) : (
              <div className="p-6 text-center text-xs text-brand-seaglass/70 bg-brand-midnight rounded-xl">
                Photo recorded with verification hash: {previewEntry.evidence.file_hash}
              </div>
            )}

            <div className="text-[11px] text-brand-seaglass/70 flex justify-between font-mono">
              <span>
                {previewEntry.period.slice(0, 7)} • {previewEntry.total_weight_kg.toLocaleString()} kg
              </span>
              <span>Hash: {previewEntry.evidence.file_hash.slice(0, 12)}…</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
