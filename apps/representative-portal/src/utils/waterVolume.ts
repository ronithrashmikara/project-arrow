/**
 * Pure water meter rollover calculation and validation.
 *
 * Formulae:
 * - Normal reading (is_rollover = false):
 *     volume_m3 = current_reading - previous_reading
 * - Meter dial rollover (is_rollover = true):
 *     volume_m3 = (max_reading - previous_reading) + current_reading + 1
 *   The `+ 1` counts the wrap transition from `max_reading` -> `0`
 *   (e.g., on a 5-digit dial with max_reading = 99999:
 *    99999 -> 00010 = (99999 - 99999) + 10 + 1 = 11 m³).
 */

export interface WaterVolumeCalculation {
  valid: boolean;
  volumeM3: number | null;
  formula: string;
  error: string | null;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function calculateWaterVolume(params: {
  previousReading: number;
  currentReading: number;
  isRollover: boolean;
  maxReading?: number | null;
}): WaterVolumeCalculation {
  const { previousReading, currentReading, isRollover, maxReading } = params;

  if (!Number.isFinite(previousReading) || !Number.isFinite(currentReading)) {
    return {
      valid: false,
      volumeM3: null,
      formula: '',
      error: 'Enter valid numeric values for previous and current meter readings.',
    };
  }

  if (previousReading < 0) {
    return {
      valid: false,
      volumeM3: null,
      formula: '',
      error: 'Previous reading cannot be negative.',
    };
  }

  if (currentReading < 0) {
    return {
      valid: false,
      volumeM3: null,
      formula: '',
      error: 'Current reading cannot be negative.',
    };
  }

  if (!isRollover) {
    if (currentReading < previousReading) {
      return {
        valid: false,
        volumeM3: null,
        formula: '',
        error: `Current reading (${currentReading}) is lower than previous reading (${previousReading}). Turn on "Meter dial rolled over" if the dial wrapped past its maximum.`,
      };
    }

    const volumeM3 = round4(currentReading - previousReading);
    return {
      valid: true,
      volumeM3,
      formula: `${currentReading} − ${previousReading} = ${volumeM3} m³`,
      error: null,
    };
  }

  // Rollover calculation
  if (maxReading === null || maxReading === undefined || !Number.isFinite(maxReading) || maxReading <= 0) {
    return {
      valid: false,
      volumeM3: null,
      formula: '',
      error: 'This meter has no maximum dial reading set (e.g. 99999). Set Max Reading on the meter before logging a rollover.',
    };
  }

  if (previousReading > maxReading) {
    return {
      valid: false,
      volumeM3: null,
      formula: '',
      error: `Previous reading (${previousReading}) cannot exceed meter max reading (${maxReading}).`,
    };
  }

  if (currentReading > maxReading) {
    return {
      valid: false,
      volumeM3: null,
      formula: '',
      error: `Current reading (${currentReading}) cannot exceed meter max reading (${maxReading}).`,
    };
  }

  const volumeM3 = round4((maxReading - previousReading) + currentReading + 1);
  return {
    valid: true,
    volumeM3,
    formula: `(${maxReading} − ${previousReading}) + ${currentReading} + 1 = ${volumeM3} m³`,
    error: null,
  };
}
