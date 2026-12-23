import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Upload,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Calculator,
  X,
  HardDriveDownload,
  Loader2,
} from 'lucide-react';
import {
  WaterEvidenceAttachment,
  WaterMeter,
  WaterReading,
  WaterReadingCreateInput,
} from '../../types/water';
import { calculateWaterVolume } from '../../utils/waterVolume';
import { computeSha256 } from '../../services/ledgerStore';

interface WaterReadingFormProps {
  propertyId: string;
  meters: WaterMeter[];
  selectedMeterId: string;
  onSelectMeter: (meterId: string) => void;
  isOnline: boolean;
  onSaveReading: (meter: WaterMeter, input: WaterReadingCreateInput) => Promise<WaterReading>;
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const WaterReadingForm: React.FC<WaterReadingFormProps> = ({
  propertyId,
  meters,
  selectedMeterId,
  onSelectMeter,
  isOnline,
  onSaveReading,
}) => {
  const activeMeters = meters.filter((m) => m.is_active);
  const selectedMeter =
    activeMeters.find((m) => m.id === selectedMeterId) || activeMeters[0] || null;

  const [periodMonth, setPeriodMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [previousReading, setPreviousReading] = useState<string>('');
  const [currentReading, setCurrentReading] = useState<string>('');
  const [isRollover, setIsRollover] = useState<boolean>(false);
  const [recordedBy, setRecordedBy] = useState<string>('Hotel Sustainability Rep');
  const [notes, setNotes] = useState<string>('');

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<WaterReading | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // Auto-fill previous_reading whenever the selected meter or its latest reading changes
  useEffect(() => {
    if (selectedMeter) {
      if (selectedMeter.latest_reading !== null && selectedMeter.latest_reading !== undefined) {
        setPreviousReading(String(selectedMeter.latest_reading));
      } else {
        setPreviousReading('0');
      }
      setCurrentReading('');
      setIsRollover(false);
      setError(null);
    }
  }, [selectedMeter?.id, selectedMeter?.latest_reading]);

  const parsedPrev = previousReading.trim() === '' ? NaN : parseFloat(previousReading);
  const parsedCurr = currentReading.trim() === '' ? NaN : parseFloat(currentReading);
  const hasBothNumbers = Number.isFinite(parsedPrev) && Number.isFinite(parsedCurr);

  const liveCalc = hasBothNumbers
    ? calculateWaterVolume({
        previousReading: parsedPrev,
        currentReading: parsedCurr,
        isRollover,
        maxReading: selectedMeter?.max_reading,
      })
    : null;

  const handlePhotoSelect = (file: File) => {
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPEG, PNG, WebP) for the meter photo.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Meter photo exceeds the 15 MB size limit.');
      return;
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const clearPhoto = () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedBanner(null);

    if (!selectedMeter) {
      setError('Please register and select an active water meter first.');
      return;
    }

    const validation = calculateWaterVolume({
      previousReading: parsedPrev,
      currentReading: parsedCurr,
      isRollover,
      maxReading: selectedMeter.max_reading,
    });

    if (!validation.valid) {
      setError(validation.error || 'Please check your meter readings.');
      return;
    }

    if (!recordedBy.trim()) {
      setError('Please enter your name or staff ID.');
      return;
    }

    setSubmitting(true);
    try {
      let evidence: WaterEvidenceAttachment | null = null;
      if (photoFile) {
        const buffer = await photoFile.arrayBuffer();
        const fileHash = await computeSha256(buffer);
        // Convert small preview to data URL so it survives reloads inside localStorage fallback
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(photoFile);
        });
        evidence = {
          file_name: photoFile.name,
          file_hash: fileHash,
          file_url: dataUrl,
          mime_type: photoFile.type,
          file_size_bytes: photoFile.size,
          uploaded_by: recordedBy.trim(),
          uploaded_at: new Date().toISOString(),
        };
      }

      const saved = await onSaveReading(selectedMeter, {
        property_id: propertyId,
        meter_id: selectedMeter.id,
        period: `${periodMonth}-01`,
        previous_reading: parsedPrev,
        current_reading: parsedCurr,
        is_rollover: isRollover,
        notes: notes.trim() || null,
        recorded_by: recordedBy.trim(),
        evidence,
      });

      setSavedBanner(saved);
      setCurrentReading('');
      setIsRollover(false);
      setNotes('');
      clearPhoto();
    } catch (err: any) {
      setError(err?.message || 'Failed to save water meter reading.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Log Monthly Water Reading
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Select a meter to auto-fill its previous reading. Volume in m³ is calculated automatically, including dial rollovers.
          </p>
        </div>
      </div>

      {activeMeters.length === 0 ? (
        <div className="p-5 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/40 text-xs text-brand-seaglass">
          Register at least one active water meter above to log monthly readings.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Meter Selector */}
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Select Water Meter *
              </label>
              <select
                value={selectedMeter?.id || ''}
                onChange={(e) => onSelectMeter(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
              >
                {activeMeters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.meter_number ? `(${m.meter_number})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Billing Month */}
            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Billing Month *
              </label>
              <input
                type="month"
                value={periodMonth}
                onChange={(e) => setPeriodMonth(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>

            {/* Recorded By */}
            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Recorded By *
              </label>
              <input
                type="text"
                value={recordedBy}
                onChange={(e) => setRecordedBy(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>

            {/* Previous Reading */}
            <div className="lg:col-span-2">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-brand-seaglass">
                  Previous Reading (m³) *
                </label>
                {selectedMeter?.latest_reading !== null &&
                  selectedMeter?.latest_reading !== undefined && (
                    <span className="text-[10px] text-brand-emerald-mint">
                      Auto-filled from last entry
                    </span>
                  )}
              </div>
              <input
                type="number"
                min="0"
                step="any"
                value={previousReading}
                onChange={(e) => setPreviousReading(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>

            {/* Current Reading */}
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Current Reading (m³) *
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={currentReading}
                onChange={(e) => setCurrentReading(e.target.value)}
                placeholder="Enter current meter dial reading"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>
          </div>

          {/* Rollover Toggle */}
          <div
            className={`p-4 rounded-xl border transition-all ${
              isRollover
                ? 'bg-brand-gold-sunset/10 border-brand-gold-sunset/60'
                : 'bg-brand-forest-shadow/50 border-brand-teal-mountain/40'
            }`}
          >
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={isRollover}
                onChange={(e) => setIsRollover(e.target.checked)}
                className="mt-0.5 rounded border-brand-teal-mountain bg-brand-midnight text-brand-gold-sunset focus:ring-brand-gold-sunset"
              />
              <div className="text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-brand-white">
                  <RotateCcw
                    className={`w-3.5 h-3.5 ${
                      isRollover ? 'text-brand-gold-sunset' : 'text-brand-seaglass/60'
                    }`}
                  />
                  <span>Meter dial rolled over (e.g. 99999 → 00010)</span>
                </div>
                <p className="text-[11px] text-brand-seaglass/70 mt-1">
                  Uses formula <span className="font-mono text-brand-white">(max_reading − previous) + current + 1</span>
                  {selectedMeter?.max_reading ? (
                    <>
                      {' '}with meter max dial <strong className="text-brand-gold-sunset font-mono">{selectedMeter.max_reading.toLocaleString()}</strong>.
                    </>
                  ) : (
                    <span className="text-brand-gold-sunset"> (No max_reading configured on this meter yet.)</span>
                  )}
                </p>
              </div>
            </label>
          </div>

          {/* Live Volume Preview / Validation */}
          {liveCalc && (
            <div
              className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                liveCalc.valid
                  ? 'bg-brand-teal-atmospheric/50 border-brand-emerald-electric/50'
                  : 'bg-brand-copper-warm/15 border-brand-gold-sunset/60'
              }`}
            >
              {liveCalc.valid ? (
                <>
                  <div className="flex items-center gap-2 text-xs text-brand-seaglass">
                    <Calculator className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
                    <div>
                      <div className="font-semibold text-brand-white">
                        Calculated Monthly Consumption
                      </div>
                      <div className="font-mono text-[11px] text-brand-seaglass/80 mt-0.5">
                        {liveCalc.formula}
                      </div>
                    </div>
                  </div>
                  <div className="text-xl font-bold font-mono text-brand-emerald-electric">
                    {liveCalc.volumeM3?.toLocaleString()} m³
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2 text-xs text-brand-gold-sunset">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span>{liveCalc.error}</span>
                </div>
              )}
            </div>
          )}

          {/* Optional Meter Photo Attachment & Notes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/50 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-brand-seaglass">
                  Meter Dial Photo (Optional Evidence)
                </span>
                {photoFile && (
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="text-[11px] text-brand-gold-sunset hover:underline flex items-center gap-1"
                  >
                    <X className="w-3 h-3" />
                    Remove
                  </button>
                )}
              </div>

              {photoPreviewUrl && photoFile ? (
                <div className="flex items-center gap-3">
                  <img
                    src={photoPreviewUrl}
                    alt="Meter dial preview"
                    className="w-16 h-16 object-cover rounded-lg border border-brand-teal-mountain/60"
                  />
                  <div className="text-xs min-w-0">
                    <div className="text-brand-white font-medium truncate">{photoFile.name}</div>
                    <div className="text-[11px] text-brand-seaglass/60">
                      {(photoFile.size / 1024).toFixed(0)} KB • Attached as reading evidence
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-teal-atmospheric/80 hover:bg-brand-teal-atmospheric border border-brand-teal-mountain text-xs text-brand-white transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5 text-brand-emerald-electric" />
                    <span>Take Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-forest-shadow hover:bg-brand-forest-shadow/80 border border-brand-teal-mountain text-xs text-brand-seaglass transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Image</span>
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handlePhotoSelect(e.target.files[0])}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handlePhotoSelect(e.target.files[0])}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Remarks / Meter Notes (Optional)
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Dial inspected during morning shift; no leaks observed..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>
          </div>

          {!isOnline && (
            <div className="p-3 rounded-xl bg-brand-gold-sunset/10 border border-brand-gold-sunset/40 text-brand-gold-sunset text-xs flex items-center gap-2">
              <HardDriveDownload className="w-4 h-4 flex-shrink-0" />
              <span>
                You are offline. Readings are saved on this device and recorded in Confirmed Ledger History.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {savedBanner && (
            <div className="p-3.5 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 text-brand-emerald-mint text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
              <span>
                Saved <strong>{savedBanner.volume_m3.toLocaleString()} m³</strong> for{' '}
                <strong>{savedBanner.meter_name}</strong> ({savedBanner.period.slice(0, 7)})
                {savedBanner.is_rollover ? ' with dial rollover.' : '.'}
              </span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting || (liveCalc !== null && !liveCalc.valid)}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving Reading...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Monthly Reading</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
