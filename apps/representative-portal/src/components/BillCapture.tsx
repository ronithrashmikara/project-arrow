import React, { useState, useRef, useCallback } from 'react';
import {
  Camera,
  Upload,
  FileText,
  AlertTriangle,
  Zap,
  Droplets,
  Flame,
  Fuel,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  HardDriveDownload,
  ArrowRight,
  Leaf,
} from 'lucide-react';
import { DocumentType, DraftExtractionResult, ImageQualityAssessment } from '../types/ocr';
import { extractBill } from '../services/api';
import { enqueueBill } from '../services/offlineQueue';
import {
  DEFAULT_CROP_RECT,
  DEFAULT_TRANSFORM_STATE,
  exportTransformedImage,
  hasActiveTransform,
  ImageTransformState,
} from '../utils/imageTransform';
import { BillImageEditor } from './ocr/BillImageEditor';

interface BillCaptureProps {
  isOnline: boolean;
  onDraftReady: (draft: DraftExtractionResult, previewUrl: string) => void;
  onQueued: () => void;
  /** Called when OCR extraction starts so the parent can pause health-check pings. */
  onExtractionStart?: () => void;
  /** Called when OCR extraction finishes (success or failure) to resume health checks. */
  onExtractionEnd?: () => void;
  /** Optional navigation shortcut to Scope 3 Capture for handwritten/food/shop receipts. */
  onNavigateToScope3?: () => void;
}

const DOCUMENT_TYPES: { id: DocumentType; label: string; icon: React.ElementType; sub: string }[] = [
  { id: 'electricity_bill', label: 'Electricity', icon: Zap, sub: 'CEB / LECO' },
  { id: 'water_bill', label: 'Water', icon: Droplets, sub: 'NWSDB' },
  { id: 'lpg_receipt', label: 'LPG Gas', icon: Flame, sub: 'Litro / Laugfs' },
  { id: 'generator_fuel', label: 'Fuel / Diesel', icon: Fuel, sub: 'CEYPETCO / LIOC' },
];

export const BillCapture: React.FC<BillCaptureProps> = ({
  isOnline,
  onDraftReady,
  onQueued,
  onExtractionStart,
  onExtractionEnd,
  onNavigateToScope3,
}) => {
  const [selectedType, setSelectedType] = useState<DocumentType>('electricity_bill');
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [transform, setTransform] = useState<ImageTransformState>({
    ...DEFAULT_TRANSFORM_STATE,
    crop: { ...DEFAULT_CROP_RECT },
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [qualityWarning, setQualityWarning] = useState<ImageQualityAssessment | null>(null);
  const [offlineSaved, setOfflineSaved] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  const handleImageLoaded = useCallback((img: HTMLImageElement) => {
    loadedImgRef.current = img;
  }, []);

  const handleFileChange = (file: File) => {
    setError(null);
    setQualityWarning(null);
    setOfflineSaved(false);

    if (!file.type.startsWith('image/')) {
      setError('Please upload an image file (JPEG, PNG, WebP).');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setError('File size exceeds the 15MB limit.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setTransform({ ...DEFAULT_TRANSFORM_STATE, crop: { ...DEFAULT_CROP_RECT } });
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const processBill = async () => {
    if (!selectedFile) return;

    setLoading(true);
    setError(null);

    // Export rotated/de-skewed/cropped image blob if edits were applied
    let fileToUpload: File = selectedFile;
    let finalPreviewUrl: string = previewUrl || '';

    if (loadedImgRef.current && hasActiveTransform(transform)) {
      try {
        const exported = await exportTransformedImage(
          loadedImgRef.current,
          transform,
          selectedFile,
        );
        fileToUpload = exported.file;
        finalPreviewUrl = exported.previewUrl;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to prepare edited bill image.');
        setLoading(false);
        return;
      }
    }

    // If offline, store directly in IndexedDB queue (no backend call needed)
    if (!isOnline) {
      try {
        await enqueueBill(fileToUpload, fileToUpload.name, selectedType);
        setOfflineSaved(true);
        setLoading(false);
        onQueued();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to save bill offline.');
        setLoading(false);
      }
      return;
    }

    // Signal parent to freeze health-check pings for the duration of inference
    onExtractionStart?.();

    // Send to FastAPI microservice
    try {
      const draft = await extractBill(fileToUpload, selectedType, fileToUpload.name);
      if (draft.quality_assessment && draft.quality_assessment.warnings?.length > 0) {
        setQualityWarning(draft.quality_assessment);
      }
      setLoading(false);
      onExtractionEnd?.();
      onDraftReady(draft, finalPreviewUrl);
    } catch (err: unknown) {
      onExtractionEnd?.();
      // If network fails during the request, offer to enqueue offline
      try {
        await enqueueBill(fileToUpload, fileToUpload.name, selectedType);
        setOfflineSaved(true);
        setError('Backend unreachable. Bill has been saved to offline queue for automatic sync.');
        onQueued();
      } catch {
        setError(err instanceof Error ? err.message : 'OCR extraction failed.');
      }
      setLoading(false);
    }
  };

  const clearSelection = () => {
    setSelectedFile(null);
    loadedImgRef.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setTransform({ ...DEFAULT_TRANSFORM_STATE, crop: { ...DEFAULT_CROP_RECT } });
    setQualityWarning(null);
    setError(null);
    setOfflineSaved(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const edited = hasActiveTransform(transform);
  const activeDocumentType =
    DOCUMENT_TYPES.find((d) => d.id === selectedType) || DOCUMENT_TYPES[0];

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl relative overflow-hidden backdrop-blur-sm">
      {/* Subtle background glow */}
      <div className="absolute top-0 right-0 w-80 h-80 bg-brand-teal-atmospheric/20 rounded-full blur-3xl pointer-events-none" />

      {/* Header & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-6 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              Bill Capture & Digitization
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Select the bill type, upload or photograph it, optionally rotate/crop/de-skew, and scan.
          </p>
        </div>

        {/* Bill Type Selector Chips */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Bill type">
          {DOCUMENT_TYPES.map((type) => {
            const Icon = type.icon;
            const isSelected = selectedType === type.id;
            return (
              <button
                key={type.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setSelectedType(type.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-left transition-all ${
                  isSelected
                    ? 'bg-brand-teal-atmospheric/95 border-2 border-brand-emerald-electric text-brand-white shadow-glow-emerald/40'
                    : 'bg-brand-forest-shadow/60 border border-brand-teal-mountain/30 text-brand-seaglass/70 hover:border-brand-teal-misty hover:text-brand-white'
                }`}
              >
                <Icon className={`w-4 h-4 flex-shrink-0 ${isSelected ? 'text-brand-emerald-electric' : 'text-brand-seaglass/60'}`} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-xs font-medium leading-none">
                    <span>{type.label}</span>
                    {isSelected && (
                      <CheckCircle2 className="w-3 h-3 text-brand-emerald-electric flex-shrink-0" />
                    )}
                  </div>
                  <div className="text-[10px] text-brand-seaglass/50 mt-0.5">{type.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Clear Active Bill Type Indicator */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/40 text-xs">
        <div className="flex items-center gap-2 text-brand-seaglass">
          <span className="text-[11px] uppercase tracking-wider text-brand-seaglass/60 font-semibold">
            Selected Bill Type:
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-emerald-electric/15 border border-brand-emerald-electric/50 text-brand-emerald-mint font-semibold">
            {activeDocumentType.label} ({activeDocumentType.sub})
          </span>
        </div>
        <span className="text-[11px] text-brand-seaglass/60">
          Switch above before scanning if uploading a different utility bill.
        </span>
      </div>

      {/* Upload Zone / Canvas Preview Editor */}
      <div className="mt-6">
        {!previewUrl || !selectedFile ? (
          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition-all cursor-pointer flex flex-col items-center justify-center relative ${
              dragActive
                ? 'border-brand-emerald-electric bg-brand-teal-atmospheric/40 scale-[0.99]'
                : 'border-brand-teal-mountain/60 bg-brand-midnight/60 hover:border-brand-emerald-fresh/50 hover:bg-brand-midnight/80'
            }`}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="w-16 h-16 rounded-2xl bg-brand-forest-shadow flex items-center justify-center border border-brand-teal-mountain/50 mb-4 shadow-lg">
              <Upload className="w-8 h-8 text-brand-emerald-fresh" />
            </div>

            <h3 className="text-base font-semibold text-brand-white">
              Drop your bill image here, or <span className="text-brand-emerald-electric underline underline-offset-4">browse</span>
            </h3>
            <p className="text-xs text-brand-seaglass/60 mt-2 max-w-sm">
              Supports CEB, LECO, NWSDB, and LPG receipts (JPEG, PNG, WebP up to 15MB). Crop, rotate, and straighten before scanning.
            </p>

            {/* Mobile / Direct Camera Option */}
            <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  cameraInputRef.current?.click();
                }}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-teal-atmospheric/80 hover:bg-brand-teal-atmospheric border border-brand-teal-mountain text-xs font-medium text-brand-white transition-colors"
              >
                <Camera className="w-4 h-4 text-brand-emerald-electric" />
                Capture with Camera
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-forest-shadow hover:bg-brand-forest-shadow/80 border border-brand-teal-mountain text-xs font-medium text-brand-seaglass transition-colors"
              >
                <FileText className="w-4 h-4 text-brand-seaglass/70" />
                Select File
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFileChange(e.target.files[0])}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFileChange(e.target.files[0])}
            />
          </div>
        ) : (
          /* Interactive Crop / Rotate / De-skew Preview Mode */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6">
              <BillImageEditor
                sourceUrl={previewUrl}
                fileName={selectedFile.name}
                fileSizeBytes={selectedFile.size}
                transform={transform}
                onTransformChange={setTransform}
                onImageLoaded={handleImageLoaded}
                disabled={loading}
              />
            </div>

            <div className="lg:col-span-6 flex flex-col justify-between h-full space-y-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-teal-atmospheric/60 border border-brand-teal-mountain text-xs text-brand-emerald-mint">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Ready to Scan ({DOCUMENT_TYPES.find((d) => d.id === selectedType)?.label})</span>
                </div>

                <h4 className="text-lg font-semibold text-brand-white mt-3">
                  Adjust & Scan Utility Bill
                </h4>
                <p className="text-xs text-brand-seaglass/70 mt-1 leading-relaxed">
                  Use the rotation, fine tilt de-skew slider (<span className="font-mono text-brand-white">-15° to +15°</span>), and crop box on the left to straighten tilted photos before scanning. Click <strong className="text-brand-white">{edited ? 'Apply & Scan' : 'Extract & Verify Text'}</strong> to digitise and verify the figures.
                </p>

                {/* Quality Warning Pill if any */}
                {qualityWarning && qualityWarning.warnings?.length > 0 && (
                  <div className="mt-4 p-3 rounded-xl bg-brand-gold-sunset/10 border border-brand-gold-sunset/40 text-brand-gold-sunset">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4 text-brand-gold-sunset flex-shrink-0" />
                      Image Quality Notice
                    </div>
                    <ul className="text-[11px] text-brand-gold-sunset/90 mt-1 space-y-0.5 list-disc list-inside">
                      {qualityWarning.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Offline Notification */}
                {!isOnline && (
                  <div className="mt-4 p-3 rounded-xl bg-brand-teal-atmospheric/40 border border-brand-teal-mountain/60 text-brand-seaglass">
                    <div className="flex items-center gap-2 text-xs font-medium text-brand-emerald-mint">
                      <HardDriveDownload className="w-4 h-4" />
                      Offline Mode Active
                    </div>
                    <p className="text-[11px] text-brand-seaglass/80 mt-1">
                      You are currently offline. Your adjusted bill image will be saved on this device and synced automatically once connectivity returns.
                    </p>
                  </div>
                )}

                {offlineSaved && (
                  <div className="mt-4 p-3 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 text-brand-emerald-mint flex items-center gap-2 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric" />
                    Bill saved to local offline queue. It will sync automatically when online.
                  </div>
                )}

                {error && (
                  <div className="mt-4 p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                    {error}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-4 border-t border-brand-teal-mountain/30">
                <button
                  type="button"
                  onClick={clearSelection}
                  disabled={loading}
                  className="px-4 py-2.5 rounded-xl border border-brand-teal-mountain/60 text-xs font-medium text-brand-seaglass/80 hover:text-brand-white hover:bg-brand-forest-shadow transition-colors"
                >
                  Change Image
                </button>

                <button
                  type="button"
                  onClick={processBill}
                  disabled={loading || offlineSaved}
                  className="flex-1 flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isOnline ? 'Reading Bill Details...' : 'Saving to Queue...'}</span>
                    </>
                  ) : offlineSaved ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Queued Successfully</span>
                    </>
                  ) : isOnline ? (
                    <>
                      <Zap className="w-4 h-4 fill-current" />
                      <span>{edited ? 'Apply & Scan' : 'Extract & Verify Text'}</span>
                    </>
                  ) : (
                    <>
                      <HardDriveDownload className="w-4 h-4" />
                      <span>{edited ? 'Apply & Save Offline' : 'Save to Offline Queue'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Helpful Routing Hint for Handwritten / Food / Shop Receipts */}
      <div className="mt-5 pt-4 border-t border-brand-teal-mountain/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-brand-seaglass/80">
          <Leaf className="w-4 h-4 text-brand-emerald-mint flex-shrink-0" />
          <span>
            Uploading a handwritten food, market, or shop receipt? Use{' '}
            <strong className="text-brand-white">Scope 3 Capture</strong> for multi-item batch entry with optional receipt OCR pre-fill.
          </span>
        </div>
        {onNavigateToScope3 && (
          <button
            type="button"
            onClick={onNavigateToScope3}
            className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-forest-shadow hover:bg-brand-teal-atmospheric/80 border border-brand-teal-mountain/60 text-xs font-semibold text-brand-emerald-mint transition-colors whitespace-nowrap"
          >
            <span>Open Scope 3 Capture</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
