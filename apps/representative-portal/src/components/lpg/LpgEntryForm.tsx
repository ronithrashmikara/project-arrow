import React, { useState, useRef, useEffect } from 'react';
import {
  Flame,
  Calculator,
  Camera,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
  HardDriveDownload,
  Loader2,
} from 'lucide-react';
import {
  LPG_CYLINDER_SIZE_PRESETS,
  LpgEntry,
  LpgEntryCreateInput,
  LpgEvidenceAttachment,
  LpgSizePreset,
} from '../../types/lpgTtvc';
import { computeSha256 } from '../../services/ledgerStore';

interface LpgEntryFormProps {
  propertyId: string;
  isOnline: boolean;
  onSaveEntry: (input: LpgEntryCreateInput) => Promise<LpgEntry>;
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const LpgEntryForm: React.FC<LpgEntryFormProps> = ({
  propertyId,
  isOnline,
  onSaveEntry,
}) => {
  const [periodMonth, setPeriodMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [sizePreset, setSizePreset] = useState<LpgSizePreset>('37.5');
  const [customSizeKg, setCustomSizeKg] = useState<string>('');
  const [cylinderCount, setCylinderCount] = useState<string>('1');
  const [supplier, setSupplier] = useState<string>('');
  const [costLkr, setCostLkr] = useState<string>('');
  const [invoiceRef, setInvoiceRef] = useState<string>('');
  const [recordedBy, setRecordedBy] = useState<string>('Hotel Sustainability Rep');
  const [notes, setNotes] = useState<string>('');

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<LpgEntry | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const effectiveSizeKg =
    sizePreset === 'custom' ? parseFloat(customSizeKg) : parseFloat(sizePreset);
  const parsedCount = Number(cylinderCount);
  const isCountValid =
    cylinderCount.trim() !== '' && Number.isInteger(parsedCount) && parsedCount > 0;
  const isSizeValid = Number.isFinite(effectiveSizeKg) && effectiveSizeKg > 0 && effectiveSizeKg <= 5000;
  const liveTotalWeightKg =
    isSizeValid && isCountValid
      ? Math.round(effectiveSizeKg * parsedCount * 10000) / 10000
      : null;

  const handlePhotoSelect = (file: File) => {
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPEG, PNG, or WebP) for the LPG receipt.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Receipt photo exceeds the 15 MB size limit.');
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

    if (!isSizeValid) {
      setError('Please enter a valid positive cylinder size in kg (up to 5,000 kg).');
      return;
    }
    if (!isCountValid) {
      setError('Cylinder count must be a whole number greater than zero.');
      return;
    }
    const parsedCost = costLkr.trim() === '' ? null : parseFloat(costLkr);
    if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      setError('Total cost (LKR) cannot be negative.');
      return;
    }
    if (!recordedBy.trim()) {
      setError('Please enter your name or staff ID.');
      return;
    }

    setSubmitting(true);
    try {
      let evidence: LpgEvidenceAttachment | null = null;
      if (photoFile) {
        const buffer = await photoFile.arrayBuffer();
        const fileHash = await computeSha256(buffer);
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

      const saved = await onSaveEntry({
        property_id: propertyId,
        period: `${periodMonth}-01`,
        cylinder_size_kg: effectiveSizeKg,
        cylinder_count: parsedCount,
        supplier: supplier.trim() || null,
        cost_lkr: parsedCost,
        invoice_ref: invoiceRef.trim() || null,
        notes: notes.trim() || null,
        recorded_by: recordedBy.trim(),
        evidence,
      });

      setSavedBanner(saved);
      setCylinderCount('1');
      setSupplier('');
      setCostLkr('');
      setInvoiceRef('');
      setNotes('');
      clearPhoto();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save LPG cylinder entry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Record LPG Cylinder Refill
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Log kitchen and utility LPG cylinder deliveries (12.5 kg, 37.5 kg, 5 kg, or custom size) with automatic weight calculation and receipt evidence.
          </p>
        </div>

        <span className="self-start sm:self-auto px-3 py-1 rounded-full text-xs font-semibold border bg-brand-gold-sunset/15 border-brand-gold-sunset/40 text-brand-gold-sunset">
          Scope 1 · Fuel
        </span>
      </div>

      {/* Cylinder Size Preset Selector */}
      <div className="space-y-2">
        <label className="block text-xs font-medium text-brand-seaglass">
          Select Cylinder Size *
        </label>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {LPG_CYLINDER_SIZE_PRESETS.map((preset) => {
            const active = sizePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setSizePreset(preset.id);
                  setError(null);
                }}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  active
                    ? 'bg-brand-teal-atmospheric/80 border-brand-emerald-electric text-brand-white shadow-glow-emerald/25'
                    : 'bg-brand-forest-shadow/60 border-brand-teal-mountain/40 text-brand-seaglass hover:border-brand-emerald-fresh/50 hover:text-brand-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      active
                        ? 'bg-brand-emerald-electric text-brand-midnight'
                        : 'bg-brand-midnight/80 text-brand-gold-sunset border border-brand-teal-mountain/50'
                    }`}
                  >
                    <Flame className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold font-mono">{preset.label}</div>
                    <div className="text-[11px] text-brand-seaglass/70 truncate">
                      {preset.subtitle}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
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

          {/* Custom Size Input (when custom selected) */}
          {sizePreset === 'custom' && (
            <div>
              <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
                Custom Size (kg) *
              </label>
              <input
                type="number"
                min="0.5"
                max="5000"
                step="any"
                value={customSizeKg}
                onChange={(e) => setCustomSizeKg(e.target.value)}
                placeholder="e.g. 25"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>
          )}

          {/* Cylinder Count */}
          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Cylinder Count *
            </label>
            <input
              type="number"
              min="1"
              step="1"
              value={cylinderCount}
              onChange={(e) => setCylinderCount(e.target.value)}
              placeholder="e.g. 6"
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>

          {/* Supplier */}
          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Supplier (Optional)
            </label>
            <input
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="e.g. Litro Gas / LAUGFS"
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>

          {/* Total Cost (LKR) */}
          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Total Cost (LKR, Optional)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={costLkr}
              onChange={(e) => setCostLkr(e.target.value)}
              placeholder="e.g. 74500"
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm font-mono text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>

          {/* Invoice Reference */}
          <div>
            <label className="block text-xs font-medium text-brand-seaglass mb-1.5">
              Invoice / Receipt Ref (Optional)
            </label>
            <input
              type="text"
              value={invoiceRef}
              onChange={(e) => setInvoiceRef(e.target.value)}
              placeholder="e.g. INV-LPG-1042"
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-sm text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>

          {/* Recorded By */}
          <div className={sizePreset === 'custom' ? 'lg:col-span-2' : 'lg:col-span-2'}>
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
        </div>

        {/* Live Auto-Calculated Total Weight Banner */}
        <div
          className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            liveTotalWeightKg !== null
              ? 'bg-brand-teal-atmospheric/50 border-brand-emerald-electric/50'
              : 'bg-brand-copper-warm/15 border-brand-gold-sunset/60'
          }`}
        >
          {liveTotalWeightKg !== null ? (
            <>
              <div className="flex items-center gap-2.5 text-xs text-brand-seaglass">
                <Calculator className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
                <div>
                  <div className="font-semibold text-brand-white">
                    Auto-Calculated Total LPG Weight
                  </div>
                  <div className="font-mono text-[11px] text-brand-seaglass/80 mt-0.5">
                    {effectiveSizeKg} kg × {parsedCount} cylinder{parsedCount === 1 ? '' : 's'} ={' '}
                    {liveTotalWeightKg.toLocaleString()} kg
                  </div>
                </div>
              </div>
              <div className="text-xl font-bold font-mono text-brand-emerald-electric">
                {liveTotalWeightKg.toLocaleString()} kg
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs text-brand-gold-sunset">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>
                Enter a positive cylinder size (kg) and a whole-number cylinder count (&gt; 0) to calculate total weight.
              </span>
            </div>
          )}
        </div>

        {/* Receipt Photo Attachment & Notes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/50 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-brand-seaglass">
                Delivery Receipt Photo (Optional Evidence)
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
                  alt="LPG receipt preview"
                  className="w-16 h-16 object-cover rounded-lg border border-brand-teal-mountain/60"
                />
                <div className="text-xs min-w-0">
                  <div className="text-brand-white font-medium truncate">{photoFile.name}</div>
                  <div className="text-[11px] text-brand-seaglass/60">
                    {(photoFile.size / 1024).toFixed(0)} KB • Attached as refill evidence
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
              Remarks / Delivery Notes (Optional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Main kitchen manifold refill, batch verified by storekeeper..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white placeholder:text-brand-seaglass/40 focus:outline-none focus:border-brand-emerald-electric"
            />
          </div>
        </div>

        {!isOnline && (
          <div className="p-3 rounded-xl bg-brand-gold-sunset/10 border border-brand-gold-sunset/40 text-brand-gold-sunset text-xs flex items-center gap-2">
            <HardDriveDownload className="w-4 h-4 flex-shrink-0" />
            <span>
              You are offline. LPG refill entries are saved on this device and recorded in Confirmed Ledger History.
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
              Saved <strong>{savedBanner.total_weight_kg.toLocaleString()} kg</strong> (
              {savedBanner.cylinder_count} × {savedBanner.cylinder_size_kg} kg) for{' '}
              <strong>{savedBanner.period.slice(0, 7)}</strong> and logged to Confirmed Ledger History.
            </span>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting || liveTotalWeightKg === null}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving LPG Refill...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Save LPG Entry</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
