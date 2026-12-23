import React, { useState } from 'react';
import {
  Droplets,
  Gauge,
  Plus,
  CheckCircle2,
  AlertCircle,
  Power,
  X,
} from 'lucide-react';
import {
  getWaterSourceLabel,
  WATER_SOURCE_OPTIONS,
  WaterMeter,
  WaterMeterCreateInput,
  WaterMeterSource,
} from '../../types/water';

interface MeterRegistrationPanelProps {
  propertyId: string;
  meters: WaterMeter[];
  selectedMeterId: string;
  onSelectMeter: (meterId: string) => void;
  onRegisterMeter: (input: WaterMeterCreateInput) => Promise<void>;
  onToggleActive: (meterId: string, nextActive: boolean) => Promise<void>;
}

export const MeterRegistrationPanel: React.FC<MeterRegistrationPanelProps> = ({
  propertyId,
  meters,
  selectedMeterId,
  onSelectMeter,
  onRegisterMeter,
  onToggleActive,
}) => {
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [showInactive, setShowInactive] = useState<boolean>(false);
  const [name, setName] = useState<string>('');
  const [source, setSource] = useState<WaterMeterSource>('nwsdb');
  const [meterNumber, setMeterNumber] = useState<string>('');
  const [maxReading, setMaxReading] = useState<string>('99999');
  const [isActive, setIsActive] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const visibleMeters = showInactive ? meters : meters.filter((m) => m.is_active);
  const activeCount = meters.filter((m) => m.is_active).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Please enter a meter name (e.g. Main NWSDB Gate Meter).');
      return;
    }

    let parsedMax: number | null = null;
    if (maxReading.trim() !== '') {
      const val = parseFloat(maxReading);
      if (!Number.isFinite(val) || val <= 0) {
        setError('Maximum dial reading must be a positive number (e.g. 99999) or left blank.');
        return;
      }
      parsedMax = val;
    }

    setSaving(true);
    try {
      await onRegisterMeter({
        property_id: propertyId,
        name: name.trim(),
        source,
        meter_number: meterNumber.trim() || null,
        max_reading: parsedMax,
        is_active: isActive,
      });
      setName('');
      setMeterNumber('');
      setMaxReading('99999');
      setSource('nwsdb');
      setIsActive(true);
      setShowAddForm(false);
    } catch (err: any) {
      setError(err?.message || 'Unable to register water meter.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Registered Water Meters
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-teal-atmospheric/80 border border-brand-teal-mountain text-brand-emerald-mint">
              {activeCount} Active
            </span>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Manage property water meters (NWSDB mains, boreholes, wells, tankers) and track each dial&apos;s latest reading.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {meters.length > activeCount && (
            <button
              type="button"
              onClick={() => setShowInactive((v) => !v)}
              className="px-3 py-2 rounded-xl border border-brand-teal-mountain/50 bg-brand-forest-shadow/60 text-xs text-brand-seaglass hover:text-brand-white transition-colors"
            >
              {showInactive ? 'Active Only' : `Show All (${meters.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setError(null);
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald/40"
          >
            {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showAddForm ? 'Close Form' : 'Register Meter'}</span>
          </button>
        </div>
      </div>

      {/* Add Meter Form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="p-5 rounded-xl bg-brand-forest-shadow/70 border border-brand-emerald-electric/40 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-white">
            <Droplets className="w-4 h-4 text-brand-emerald-electric" />
            <span>Add New Water Meter</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Meter Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Main NWSDB Gate Meter"
                required
                className="w-full px-3.5 py-2 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Water Source *
              </label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as WaterMeterSource)}
                className="w-full px-3.5 py-2 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white focus:outline-none focus:border-brand-emerald-electric"
              >
                {WATER_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Meter / Account Number
              </label>
              <input
                type="text"
                value={meterNumber}
                onChange={(e) => setMeterNumber(e.target.value)}
                placeholder="e.g. 42/24/731/266/19"
                className="w-full px-3.5 py-2 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Max Dial Reading (Rollover)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                value={maxReading}
                onChange={(e) => setMaxReading(e.target.value)}
                placeholder="e.g. 99999"
                className="w-full px-3.5 py-2 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-brand-seaglass cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-brand-teal-mountain bg-brand-midnight text-brand-emerald-electric focus:ring-brand-emerald-electric"
              />
              <span>Meter is active for monthly reporting</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold hover:bg-brand-emerald-fresh transition-all disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Saving Meter...' : 'Save Meter'}</span>
            </button>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </form>
      )}

      {/* Meter Cards Grid */}
      {visibleMeters.length === 0 ? (
        <div className="py-10 text-center border border-dashed border-brand-teal-mountain/50 rounded-2xl bg-brand-midnight/40 space-y-2">
          <Gauge className="w-8 h-8 text-brand-seaglass/40 mx-auto" />
          <p className="text-sm font-medium text-brand-white">No active water meters registered</p>
          <p className="text-xs text-brand-seaglass/60">
            Click &ldquo;Register Meter&rdquo; above to add your NWSDB mains meter, borehole, or sub-meter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleMeters.map((meter) => {
            const isSelected = meter.id === selectedMeterId;
            return (
              <div
                key={meter.id}
                onClick={() => meter.is_active && onSelectMeter(meter.id)}
                className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 ${
                  !meter.is_active
                    ? 'bg-brand-midnight/40 border-brand-teal-mountain/25 opacity-60'
                    : isSelected
                      ? 'bg-brand-teal-atmospheric/90 border-brand-emerald-electric/70 shadow-glow-emerald/20 cursor-pointer'
                      : 'bg-brand-forest-shadow/60 border-brand-teal-mountain/40 hover:border-brand-emerald-fresh/50 cursor-pointer'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Droplets
                        className={`w-4 h-4 flex-shrink-0 ${
                          isSelected ? 'text-brand-emerald-electric' : 'text-brand-emerald-fresh'
                        }`}
                      />
                      <h3 className="text-sm font-semibold text-brand-white truncate">
                        {meter.name}
                      </h3>
                    </div>
                    <div className="text-[11px] text-brand-seaglass/70 mt-1 font-mono truncate">
                      {meter.meter_number || 'No serial / account number'}
                    </div>
                  </div>

                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-midnight/70 border border-brand-teal-mountain/60 text-brand-emerald-mint whitespace-nowrap">
                    {getWaterSourceLabel(meter.source)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-brand-midnight/70 border border-brand-teal-mountain/30 text-xs">
                  <div>
                    <div className="text-[10px] text-brand-seaglass/60">Latest Reading</div>
                    <div className="font-mono font-bold text-brand-emerald-electric mt-0.5">
                      {meter.latest_reading !== null && meter.latest_reading !== undefined
                        ? meter.latest_reading.toLocaleString()
                        : 'No reading yet'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-brand-seaglass/60">Dial Max</div>
                    <div className="font-mono text-brand-white mt-0.5">
                      {meter.max_reading ? meter.max_reading.toLocaleString() : 'Not set'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span className="text-brand-seaglass/60">
                    {meter.latest_reading_period
                      ? `Last logged: ${meter.latest_reading_period.slice(0, 7)}`
                      : 'Ready for first reading'}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleActive(meter.id, !meter.is_active);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-medium transition-colors ${
                      meter.is_active
                        ? 'border-brand-teal-mountain/50 text-brand-seaglass hover:text-brand-gold-sunset hover:border-brand-gold-sunset/50'
                        : 'border-brand-emerald-fresh/40 text-brand-emerald-mint hover:bg-brand-emerald-fresh/10'
                    }`}
                    title={meter.is_active ? 'Deactivate meter' : 'Reactivate meter'}
                  >
                    <Power className="w-3 h-3" />
                    <span>{meter.is_active ? 'Active' : 'Inactive'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
