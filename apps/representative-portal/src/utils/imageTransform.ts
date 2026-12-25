/**
 * Client-side canvas image transformation and quality-hint utilities
 * for pre-OCR bill capture (rotate 90°, fine de-skew -15°..+15°, rectangular crop).
 */

export type QuarterRotation = 0 | 90 | 180 | 270;

export interface NormalizedCropRect {
  /** Normalized left edge (0..1). */
  x: number;
  /** Normalized top edge (0..1). */
  y: number;
  /** Normalized width (0..1). */
  width: number;
  /** Normalized height (0..1). */
  height: number;
}

export interface ImageTransformState {
  rotateQuarter: QuarterRotation;
  /** Fine tilt / de-skew angle in degrees (-15 to +15). */
  skewDeg: number;
  cropEnabled: boolean;
  crop: NormalizedCropRect;
}

export interface ClientImageQualityHint {
  level: 'good' | 'warn';
  label: string;
  detail: string;
}

export const DEFAULT_CROP_RECT: NormalizedCropRect = {
  x: 0.05,
  y: 0.05,
  width: 0.9,
  height: 0.9,
};

export const DEFAULT_TRANSFORM_STATE: ImageTransformState = {
  rotateQuarter: 0,
  skewDeg: 0,
  cropEnabled: false,
  crop: { ...DEFAULT_CROP_RECT },
};

export function hasActiveTransform(state: ImageTransformState): boolean {
  if (state.rotateQuarter !== 0 || Math.abs(state.skewDeg) >= 0.05) {
    return true;
  }
  if (!state.cropEnabled) return false;
  const { x, y, width, height } = state.crop;
  return x > 0.005 || y > 0.005 || width < 0.995 || height < 0.995;
}

export function clampCropRect(rect: NormalizedCropRect): NormalizedCropRect {
  const minSize = 0.12;
  const x = Math.max(0, Math.min(1 - minSize, rect.x));
  const y = Math.max(0, Math.min(1 - minSize, rect.y));
  const width = Math.max(minSize, Math.min(1 - x, rect.width));
  const height = Math.max(minSize, Math.min(1 - y, rect.height));
  return { x, y, width, height };
}

/** Compute rotated bounding dimensions before crop. */
export function getRotatedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotateQuarter: QuarterRotation,
  skewDeg: number,
): { width: number; height: number } {
  const totalRad = ((rotateQuarter + skewDeg) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(totalRad));
  const absSin = Math.abs(Math.sin(totalRad));
  return {
    width: Math.max(1, Math.round(naturalWidth * absCos + naturalHeight * absSin)),
    height: Math.max(1, Math.round(naturalWidth * absSin + naturalHeight * absCos)),
  };
}

/** Compute effective output dimensions after rotation, de-skew, and optional crop. */
export function getOutputDimensions(
  naturalWidth: number,
  naturalHeight: number,
  state: ImageTransformState,
): { width: number; height: number } {
  const rotated = getRotatedDimensions(
    naturalWidth,
    naturalHeight,
    state.rotateQuarter,
    state.skewDeg,
  );
  if (!state.cropEnabled) return rotated;
  const clamped = clampCropRect(state.crop);
  return {
    width: Math.max(1, Math.round(rotated.width * clamped.width)),
    height: Math.max(1, Math.round(rotated.height * clamped.height)),
  };
}

/** Generate client-side resolution and aspect-ratio quality hints before upload. */
export function analyzeClientImageQuality(
  naturalWidth: number,
  naturalHeight: number,
  state: ImageTransformState,
): ClientImageQualityHint[] {
  if (naturalWidth <= 0 || naturalHeight <= 0) return [];

  const { width, height } = getOutputDimensions(naturalWidth, naturalHeight, state);
  const minSide = Math.min(width, height);
  const maxSide = Math.max(width, height);
  const aspect = width / height;

  const hints: ClientImageQualityHint[] = [];

  if (minSide < 500 || maxSide < 750) {
    hints.push({
      level: 'warn',
      label: `Low Resolution (${width} × ${height} px)`,
      detail: 'Small bill text or handwritten digits may be harder to read. Try zooming in or reducing the crop.',
    });
  } else {
    hints.push({
      level: 'good',
      label: `Good Resolution (${width} × ${height} px)`,
      detail: 'Clear image dimensions suitable for utility bill extraction.',
    });
  }

  if (aspect > 4.0 || aspect < 0.22) {
    hints.push({
      level: 'warn',
      label: `Extreme Aspect Ratio (${aspect.toFixed(2)}:1)`,
      detail: 'Verify that account numbers, units, and totals are not cut off by the crop frame.',
    });
  }

  return hints;
}

/** Draw rotated + de-skewed image onto a canvas (optionally drawing the interactive crop overlay). */
export function drawPreviewCanvas(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  state: ImageTransformState,
  maxPreviewDimension: number = 900,
): { displayWidth: number; displayHeight: number } {
  const rotated = getRotatedDimensions(
    img.naturalWidth,
    img.naturalHeight,
    state.rotateQuarter,
    state.skewDeg,
  );
  const scale = Math.min(1, maxPreviewDimension / Math.max(rotated.width, rotated.height));
  const canvasW = Math.max(1, Math.round(rotated.width * scale));
  const canvasH = Math.max(1, Math.round(rotated.height * scale));

  canvas.width = canvasW;
  canvas.height = canvasH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return { displayWidth: canvasW, displayHeight: canvasH };

  ctx.save();
  ctx.fillStyle = '#040A05';
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.translate(canvasW / 2, canvasH / 2);
  ctx.rotate(((state.rotateQuarter + state.skewDeg) * Math.PI) / 180);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  // Subtle alignment guide lines when tilting
  if (Math.abs(state.skewDeg) >= 0.1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(108, 233, 180, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const frac of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, canvasH * frac);
      ctx.lineTo(canvasW, canvasH * frac);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draw rectangular crop overlay when crop mode is enabled
  if (state.cropEnabled) {
    const c = clampCropRect(state.crop);
    const rx = Math.round(c.x * canvasW);
    const ry = Math.round(c.y * canvasH);
    const rw = Math.round(c.width * canvasW);
    const rh = Math.round(c.height * canvasH);

    ctx.save();
    ctx.fillStyle = 'rgba(4, 10, 5, 0.62)';
    // Top, bottom, left, right dimmed regions
    ctx.fillRect(0, 0, canvasW, ry);
    ctx.fillRect(0, ry + rh, canvasW, canvasH - (ry + rh));
    ctx.fillRect(0, ry, rx, rh);
    ctx.fillRect(rx + rw, ry, canvasW - (rx + rw), rh);

    // Crop frame border (Electric Emerald)
    ctx.strokeStyle = '#2BE38B';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx + 1, ry + 1, Math.max(1, rw - 2), Math.max(1, rh - 2));

    // Rule-of-thirds inner grid
    ctx.strokeStyle = 'rgba(43, 227, 139, 0.32)';
    ctx.lineWidth = 1;
    for (const frac of [1 / 3, 2 / 3]) {
      ctx.beginPath();
      ctx.moveTo(rx + rw * frac, ry);
      ctx.lineTo(rx + rw * frac, ry + rh);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rx, ry + rh * frac);
      ctx.lineTo(rx + rw, ry + rh * frac);
      ctx.stroke();
    }

    // Corner handles
    const handle = Math.min(14, Math.max(8, Math.round(Math.min(rw, rh) * 0.08)));
    ctx.fillStyle = '#2BE38B';
    const corners = [
      [rx, ry],
      [rx + rw - handle, ry],
      [rx, ry + rh - handle],
      [rx + rw - handle, ry + rh - handle],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillRect(cx, cy, handle, 3);
      ctx.fillRect(cx, cy, 3, handle);
    }
    ctx.restore();
  }

  return { displayWidth: canvasW, displayHeight: canvasH };
}

/**
 * Render final transformed (rotated + de-skewed + cropped) image to a JPEG File
 * ready for `/api/v1/ocr/extract` or IndexedDB offline queueing.
 */
export async function exportTransformedImage(
  img: HTMLImageElement,
  state: ImageTransformState,
  originalFile: File,
  maxOutputDimension: number = 2200,
): Promise<{ file: File; previewUrl: string }> {
  if (!hasActiveTransform(state)) {
    return {
      file: originalFile,
      previewUrl: URL.createObjectURL(originalFile),
    };
  }

  const rotated = getRotatedDimensions(
    img.naturalWidth,
    img.naturalHeight,
    state.rotateQuarter,
    state.skewDeg,
  );
  const scale = Math.min(1, maxOutputDimension / Math.max(rotated.width, rotated.height));
  const rotW = Math.max(1, Math.round(rotated.width * scale));
  const rotH = Math.max(1, Math.round(rotated.height * scale));

  // Step 1: render rotated + de-skewed image onto white paper background
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rotCtx = rotCanvas.getContext('2d');
  if (!rotCtx) {
    throw new Error('Browser canvas context is unavailable.');
  }

  rotCtx.fillStyle = '#FFFFFF';
  rotCtx.fillRect(0, 0, rotW, rotH);
  rotCtx.translate(rotW / 2, rotH / 2);
  rotCtx.rotate(((state.rotateQuarter + state.skewDeg) * Math.PI) / 180);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  rotCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

  // Step 2: apply rectangular crop if enabled
  let outCanvas = rotCanvas;
  if (state.cropEnabled) {
    const c = clampCropRect(state.crop);
    const sx = Math.round(c.x * rotW);
    const sy = Math.round(c.y * rotH);
    const sw = Math.max(1, Math.round(c.width * rotW));
    const sh = Math.max(1, Math.round(c.height * rotH));

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) {
      throw new Error('Browser canvas context is unavailable.');
    }
    cropCtx.fillStyle = '#FFFFFF';
    cropCtx.fillRect(0, 0, sw, sh);
    cropCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    outCanvas = cropCanvas;
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to export processed bill image.'));
      },
      'image/jpeg',
      0.92,
    );
  });

  const baseName = originalFile.name.replace(/\.[^.]+$/, '') || 'bill';
  const processedFile = new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });

  return {
    file: processedFile,
    previewUrl: URL.createObjectURL(processedFile),
  };
}
