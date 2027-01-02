import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  RotateCcw,
  RotateCw,
  Crop,
  SlidersHorizontal,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Maximize2,
} from 'lucide-react';
import {
  analyzeClientImageQuality,
  clampCropRect,
  DEFAULT_CROP_RECT,
  DEFAULT_TRANSFORM_STATE,
  drawPreviewCanvas,
  hasActiveTransform,
  ImageTransformState,
  QuarterRotation,
} from '../../utils/imageTransform';

interface BillImageEditorProps {
  sourceUrl: string;
  fileName: string;
  fileSizeBytes: number;
  transform: ImageTransformState;
  onTransformChange: (next: ImageTransformState) => void;
  onImageLoaded: (img: HTMLImageElement) => void;
  disabled?: boolean;
}

export const BillImageEditor: React.FC<BillImageEditorProps> = ({
  sourceUrl,
  fileName,
  fileSizeBytes,
  transform,
  onTransformChange,
  onImageLoaded,
  disabled = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);

  // Drag-to-crop state (normalized 0..1 coordinates)
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);

  // Load source image into an offscreen HTMLImageElement
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
      onImageLoaded(img);
    };
    img.src = sourceUrl;
    return () => {
      imgRef.current = null;
    };
  }, [sourceUrl]);

  // Redraw canvas preview whenever image or transform changes
  useEffect(() => {
    if (!imgRef.current || !canvasRef.current || !naturalSize) return;
    drawPreviewCanvas(imgRef.current, canvasRef.current, transform);
  }, [naturalSize, transform]);

  const qualityHints = useMemo(() => {
    if (!naturalSize) return [];
    return analyzeClientImageQuality(naturalSize.width, naturalSize.height, transform);
  }, [naturalSize, transform]);

  const isEdited = hasActiveTransform(transform);

  const rotateBy = (delta: 90 | -90) => {
    const nextAngle = (((transform.rotateQuarter + delta) % 360) + 360) % 360;
    onTransformChange({
      ...transform,
      rotateQuarter: nextAngle as QuarterRotation,
    });
  };

  const applyCropPreset = (preset: 'full' | 'trim5' | 'trim10' | 'center_receipt') => {
    if (preset === 'full') {
      onTransformChange({
        ...transform,
        cropEnabled: false,
        crop: { x: 0, y: 0, width: 1, height: 1 },
      });
      return;
    }
    if (preset === 'trim5') {
      onTransformChange({
        ...transform,
        cropEnabled: true,
        crop: { x: 0.05, y: 0.05, width: 0.9, height: 0.9 },
      });
      return;
    }
    if (preset === 'trim10') {
      onTransformChange({
        ...transform,
        cropEnabled: true,
        crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      });
      return;
    }
    onTransformChange({
      ...transform,
      cropEnabled: true,
      crop: { x: 0.15, y: 0.05, width: 0.7, height: 0.9 },
    });
  };

  const getNormalizedPointer = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!transform.cropEnabled || disabled) return;
    const pt = getNormalizedPointer(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragOrigin(pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragOrigin || !transform.cropEnabled || disabled) return;
    const pt = getNormalizedPointer(e);
    if (!pt) return;
    const x = Math.min(dragOrigin.x, pt.x);
    const y = Math.min(dragOrigin.y, pt.y);
    const width = Math.abs(pt.x - dragOrigin.x);
    const height = Math.abs(pt.y - dragOrigin.y);
    if (width >= 0.04 && height >= 0.04) {
      onTransformChange({
        ...transform,
        crop: clampCropRect({ x, y, width, height }),
      });
    }
  };

  const handlePointerUp = () => {
    setDragOrigin(null);
  };

  const handleReset = () => {
    onTransformChange({
      ...DEFAULT_TRANSFORM_STATE,
      crop: { ...DEFAULT_CROP_RECT },
    });
  };

  return (
    <div className="bg-brand-midnight/90 border border-brand-teal-mountain/50 rounded-xl p-3.5 space-y-3">
      {/* Canvas Header */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-brand-seaglass/70">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-brand-white truncate max-w-[180px]" title={fileName}>
            {fileName}
          </span>
          <span className="text-brand-seaglass/50">{(fileSizeBytes / 1024).toFixed(0)} KB</span>
          {isEdited && (
            <span className="px-1.5 py-0.5 rounded bg-brand-emerald-electric/15 border border-brand-emerald-electric/40 text-[10px] font-semibold text-brand-emerald-mint">
              Adjusted
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleReset}
          disabled={disabled || !isEdited}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-brand-teal-mountain/60 text-[11px] text-brand-seaglass hover:text-brand-white hover:bg-brand-forest-shadow disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          title="Reset rotation, tilt, and crop"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Live Canvas Preview */}
      <div className="relative flex items-center justify-center rounded-lg bg-brand-midnight border border-brand-teal-mountain/40 overflow-hidden p-2 min-h-[220px]">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`max-h-80 max-w-full w-auto h-auto rounded shadow-inner touch-none ${
            transform.cropEnabled ? 'cursor-crosshair' : 'cursor-default'
          }`}
        />
        {transform.cropEnabled && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-brand-midnight/90 border border-brand-emerald-electric/50 text-[10px] text-brand-emerald-mint pointer-events-none whitespace-nowrap">
            Drag on image to draw crop area
          </div>
        )}
      </div>

      {/* Rotate & Crop Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => rotateBy(-90)}
            disabled={disabled}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-forest-shadow border border-brand-teal-mountain/60 text-xs text-brand-white hover:border-brand-emerald-electric/60 disabled:opacity-50 transition-colors"
            title="Rotate 90° left"
          >
            <RotateCcw className="w-3.5 h-3.5 text-brand-emerald-mint" />
            <span>-90°</span>
          </button>

          <button
            type="button"
            onClick={() => rotateBy(90)}
            disabled={disabled}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-forest-shadow border border-brand-teal-mountain/60 text-xs text-brand-white hover:border-brand-emerald-electric/60 disabled:opacity-50 transition-colors"
            title="Rotate 90° right"
          >
            <RotateCw className="w-3.5 h-3.5 text-brand-emerald-mint" />
            <span>+90°</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onTransformChange({
                ...transform,
                cropEnabled: !transform.cropEnabled,
              })
            }
            disabled={disabled}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              transform.cropEnabled
                ? 'bg-brand-emerald-electric text-brand-midnight border-brand-emerald-electric font-bold'
                : 'bg-brand-forest-shadow border-brand-teal-mountain/60 text-brand-seaglass hover:text-brand-white hover:border-brand-emerald-electric/60'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>{transform.cropEnabled ? 'Crop On' : 'Crop'}</span>
          </button>
        </div>

        <span className="text-[11px] font-mono text-brand-seaglass/70">
          Angle: {(transform.rotateQuarter + transform.skewDeg).toFixed(1)}°
        </span>
      </div>

      {/* Fine De-skew / Tilt Slider (-15° to +15°) */}
      <div className="p-2.5 rounded-lg bg-brand-forest-shadow/50 border border-brand-teal-mountain/40 space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-brand-seaglass font-medium">
            <SlidersHorizontal className="w-3 h-3 text-brand-emerald-mint" />
            Fine Tilt / De-skew
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-brand-emerald-mint font-semibold">
              {transform.skewDeg > 0 ? `+${transform.skewDeg.toFixed(1)}°` : `${transform.skewDeg.toFixed(1)}°`}
            </span>
            {transform.skewDeg !== 0 && (
              <button
                type="button"
                onClick={() => onTransformChange({ ...transform, skewDeg: 0 })}
                disabled={disabled}
                className="text-[10px] text-brand-seaglass/70 hover:text-brand-white underline"
              >
                0°
              </button>
            )}
          </div>
        </div>
        <input
          type="range"
          min={-15}
          max={15}
          step={0.5}
          value={transform.skewDeg}
          disabled={disabled}
          onChange={(e) =>
            onTransformChange({ ...transform, skewDeg: parseFloat(e.target.value) })
          }
          aria-label="Fine tilt de-skew angle"
          className="w-full accent-brand-emerald-electric cursor-pointer"
        />
        <div className="flex justify-between text-[10px] font-mono text-brand-seaglass/50">
          <span>-15°</span>
          <span>0°</span>
          <span>+15°</span>
        </div>
      </div>

      {/* Crop Presets (shown when Crop toggle is active) */}
      {transform.cropEnabled && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] text-brand-seaglass/70 mr-1 inline-flex items-center gap-1">
            <Maximize2 className="w-3 h-3" />
            Presets:
          </span>
          {(
            [
              { id: 'trim5', label: 'Trim 5%' },
              { id: 'trim10', label: 'Trim 10%' },
              { id: 'center_receipt', label: 'Center Slip' },
              { id: 'full', label: 'Full Frame' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => applyCropPreset(p.id)}
              className="px-2 py-0.5 rounded-md bg-brand-teal-atmospheric/60 border border-brand-teal-mountain text-[10px] text-brand-seaglass hover:text-brand-white hover:border-brand-emerald-electric/60 transition-colors"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Client-Side Quality Hint Badges */}
      {qualityHints.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1 border-t border-brand-teal-mountain/30">
          {qualityHints.map((hint, idx) => (
            <div
              key={idx}
              title={hint.detail}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border ${
                hint.level === 'warn'
                  ? 'bg-brand-gold-sunset/15 border-brand-gold-sunset/50 text-brand-gold-sunset'
                  : 'bg-brand-emerald-fresh/10 border-brand-emerald-fresh/40 text-brand-emerald-mint'
              }`}
            >
              {hint.level === 'warn' ? (
                <AlertTriangle className="w-3 h-3 flex-shrink-0" />
              ) : (
                <CheckCircle2 className="w-3 h-3 flex-shrink-0" />
              )}
              <span>{hint.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
