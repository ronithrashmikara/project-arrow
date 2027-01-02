import React, { useState } from 'react';
import {
  Clock,
  RotateCcw,
  Image as ImageIcon,
  Droplets,
  X,
} from 'lucide-react';
import { WaterMeter, WaterReading } from '../../types/water';

interface WaterReadingHistoryProps {
  meters: WaterMeter[];
  readings: WaterReading[];
}

export const WaterReadingHistory: React.FC<WaterReadingHistoryProps> = ({
  meters,
  readings,
}) => {
  const [meterFilter, setMeterFilter] = useState<string>('all');
  const [previewReading, setPreviewReading] = useState<WaterReading | null>(null);

  const filtered =
    meterFilter === 'all'
      ? readings
      : readings.filter((r) => r.meter_id === meterFilter);

  const totalVolume = filtered.reduce((sum, r) => sum + r.volume_m3, 0);

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Water Reading History
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Recent monthly dial readings, calculated cubic meters, rollover indicators, and photo attachments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-forest-shadow/80 border border-brand-teal-mountain/50 text-xs">
            <Droplets className="w-3.5 h-3.5 text-brand-emerald-electric" />
            <span className="text-brand-seaglass">Total:</span>
            <span className="font-mono font-bold text-brand-emerald-mint">
              {totalVolume.toLocaleString(undefined, { maximumFractionDigits: 2 })} m³
            </span>
          </div>

          <select
            value={meterFilter}
            onChange={(e) => setMeterFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white focus:outline-none focus:border-brand-emerald-electric"
          >
            <option value="all">All Meters ({readings.length})</option>
            {meters.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Readings Table */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-brand-teal-mountain/50 rounded-2xl bg-brand-midnight/40 space-y-2">
          <Clock className="w-8 h-8 text-brand-seaglass/40 mx-auto" />
          <p className="text-sm font-medium text-brand-white">No water readings recorded yet</p>
          <p className="text-xs text-brand-seaglass/60">
            Log a monthly reading above to see consumption history and rollover calculations here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-brand-teal-mountain/50 bg-brand-midnight/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-brand-forest-shadow text-brand-seaglass border-b border-brand-teal-mountain/50">
              <tr>
                <th className="py-3 px-4 font-semibold">Period</th>
                <th className="py-3 px-4 font-semibold">Meter</th>
                <th className="py-3 px-4 font-semibold">Previous</th>
                <th className="py-3 px-4 font-semibold">Current</th>
                <th className="py-3 px-4 font-semibold">Volume (m³)</th>
                <th className="py-3 px-4 font-semibold">Flags</th>
                <th className="py-3 px-4 font-semibold">Photo</th>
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

                  <td className="py-3 px-4">
                    <div className="font-medium text-brand-white">{entry.meter_name}</div>
                    {entry.recorded_by && (
                      <div className="text-[10px] text-brand-seaglass/60">{entry.recorded_by}</div>
                    )}
                  </td>

                  <td className="py-3 px-4 font-mono text-brand-seaglass whitespace-nowrap">
                    {entry.previous_reading.toLocaleString()}
                  </td>

                  <td className="py-3 px-4 font-mono text-brand-white whitespace-nowrap">
                    {entry.current_reading.toLocaleString()}
                  </td>

                  <td
                    className="py-3 px-4 font-mono font-bold text-brand-emerald-electric whitespace-nowrap"
                    title={entry.formula_used}
                  >
                    {entry.volume_m3.toLocaleString()} m³
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">
                    {entry.is_rollover ? (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-gold-sunset/20 border border-brand-gold-sunset/60 text-brand-gold-sunset"
                        title={entry.formula_used}
                      >
                        <RotateCcw className="w-3 h-3" />
                        Rollover
                      </span>
                    ) : (
                      <span className="text-[11px] text-brand-seaglass/50">Normal</span>
                    )}
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">
                    {entry.evidence ? (
                      <button
                        type="button"
                        onClick={() => setPreviewReading(entry)}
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

      {/* Photo Preview Lightbox */}
      {previewReading?.evidence && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setPreviewReading(null)}
        >
          <div
            className="max-w-lg w-full bg-brand-forest-deep border border-brand-teal-mountain/60 rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-brand-teal-mountain/40">
              <div>
                <h3 className="text-sm font-bold text-brand-white">
                  {previewReading.meter_name} — {previewReading.period.slice(0, 7)}
                </h3>
                <p className="text-[11px] text-brand-seaglass/70 font-mono">
                  {previewReading.evidence.file_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReading(null)}
                className="p-1.5 rounded-lg text-brand-seaglass/70 hover:text-brand-white hover:bg-brand-forest-shadow"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {previewReading.evidence.file_url ? (
              <img
                src={previewReading.evidence.file_url}
                alt="Water meter dial evidence"
                className="max-h-80 w-full object-contain rounded-xl bg-brand-midnight border border-brand-teal-mountain/40"
              />
            ) : (
              <div className="p-6 text-center text-xs text-brand-seaglass/70 bg-brand-midnight rounded-xl">
                Photo recorded with verification hash: {previewReading.evidence.file_hash}
              </div>
            )}

            <div className="text-[11px] text-brand-seaglass/70 flex justify-between font-mono">
              <span>{previewReading.formula_used}</span>
              <span>Hash: {previewReading.evidence.file_hash.slice(0, 12)}…</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
