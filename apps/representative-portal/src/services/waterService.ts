/**
 * Water Meter Repository & API Service Layer.
 *
 * - Attempts live FastAPI calls (`/api/v1/water/meters`, `/api/v1/water/readings`)
 *   when online.
 * - Persists locally in localStorage as an automatic offline / mock fallback so
 *   the module works immediately even when Postgres or the backend is unavailable.
 */

import {
  WaterMeter,
  WaterMeterCreateInput,
  WaterReading,
  WaterReadingCreateInput,
} from '../types/water';
import { calculateWaterVolume } from '../utils/waterVolume';
import { addLedgerEntry, computeSha256 } from './ledgerStore';

const API_BASE_URL = 'http://localhost:8000/api/v1';
const REQUEST_TIMEOUT_MS = 10_000;

export const DEFAULT_PROPERTY_ID = 'prop-cinnamon-wild-yala';

const METERS_STORAGE_KEY = 'project_arrow_water_meters_v1';
const READINGS_STORAGE_KEY = 'project_arrow_water_readings_v1';

const DEFAULT_DEMO_METERS: WaterMeter[] = [
  {
    id: 'meter-nwsdb-main-01',
    property_id: DEFAULT_PROPERTY_ID,
    name: 'Main NWSDB Gate Meter',
    source: 'nwsdb',
    meter_number: '42/24/731/266/19',
    max_reading: 99999,
    is_active: true,
    created_at: '2026-10-01T08:00:00.000Z',
    latest_reading: 99965,
    latest_reading_period: '2026-10-01',
  },
  {
    id: 'meter-borehole-garden-02',
    property_id: DEFAULT_PROPERTY_ID,
    name: 'Garden Borehole Sub-Meter',
    source: 'borehole',
    meter_number: 'BH-YALA-02',
    max_reading: 9999,
    is_active: true,
    created_at: '2026-10-01T08:05:00.000Z',
    latest_reading: 1420,
    latest_reading_period: '2026-10-01',
  },
];

const DEFAULT_DEMO_READINGS: WaterReading[] = [
  {
    id: 'wread-demo-01',
    property_id: DEFAULT_PROPERTY_ID,
    meter_id: 'meter-nwsdb-main-01',
    meter_name: 'Main NWSDB Gate Meter',
    period: '2026-10-01',
    previous_reading: 99937,
    current_reading: 99965,
    volume_m3: 28,
    is_rollover: false,
    formula_used: '99965 − 99937 = 28 m³',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-31T10:30:00.000Z',
    sync_status: 'synced',
  },
  {
    id: 'wread-demo-02',
    property_id: DEFAULT_PROPERTY_ID,
    meter_id: 'meter-borehole-garden-02',
    meter_name: 'Garden Borehole Sub-Meter',
    period: '2026-10-01',
    previous_reading: 1385,
    current_reading: 1420,
    volume_m3: 35,
    is_rollover: false,
    formula_used: '1420 − 1385 = 35 m³',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-31T10:40:00.000Z',
    sync_status: 'synced',
  },
];

function loadLocalMeters(): WaterMeter[] {
  try {
    const raw = localStorage.getItem(METERS_STORAGE_KEY);
    if (!raw) {
      saveLocalMeters(DEFAULT_DEMO_METERS);
      return DEFAULT_DEMO_METERS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_DEMO_METERS;
  } catch {
    return DEFAULT_DEMO_METERS;
  }
}

function saveLocalMeters(meters: WaterMeter[]): void {
  try {
    localStorage.setItem(METERS_STORAGE_KEY, JSON.stringify(meters));
  } catch {
    // Ignore storage quota errors
  }
}

function loadLocalReadings(): WaterReading[] {
  try {
    const raw = localStorage.getItem(READINGS_STORAGE_KEY);
    if (!raw) {
      saveLocalReadings(DEFAULT_DEMO_READINGS);
      return DEFAULT_DEMO_READINGS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_DEMO_READINGS;
  } catch {
    return DEFAULT_DEMO_READINGS;
  }
}

function saveLocalReadings(readings: WaterReading[]): void {
  try {
    localStorage.setItem(READINGS_STORAGE_KEY, JSON.stringify(readings));
  } catch {
    // Ignore storage quota errors
  }
}

function enrichMetersWithLatest(meters: WaterMeter[], readings: WaterReading[]): WaterMeter[] {
  return meters.map((meter) => {
    const forMeter = readings.filter((r) => r.meter_id === meter.id);
    if (forMeter.length === 0) return meter;
    const latest = [...forMeter].sort((a, b) => {
      const pCmp = b.period.localeCompare(a.period);
      return pCmp !== 0 ? pCmp : b.created_at.localeCompare(a.created_at);
    })[0];
    return {
      ...meter,
      latest_reading: latest.current_reading,
      latest_reading_period: latest.period,
    };
  });
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Load meters for a property (API-first with automatic localStorage fallback). */
export async function fetchWaterMeters(
  propertyId: string = DEFAULT_PROPERTY_ID,
  isOnline: boolean = navigator.onLine,
): Promise<{ meters: WaterMeter[]; fromBackend: boolean }> {
  const localMeters = loadLocalMeters().filter((m) => m.property_id === propertyId);
  const localReadings = loadLocalReadings().filter((r) => r.property_id === propertyId);

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/water/meters?property_id=${encodeURIComponent(propertyId)}`,
      );
      if (res.ok) {
        const remoteMeters: WaterMeter[] = await res.json();
        if (remoteMeters.length > 0) {
          saveLocalMeters(remoteMeters);
          return { meters: remoteMeters, fromBackend: true };
        }
      }
    } catch {
      // Fall back to local cache seamlessly
    }
  }

  return {
    meters: enrichMetersWithLatest(localMeters, localReadings),
    fromBackend: false,
  };
}

/** Register a new water meter (syncs to backend when online, persists locally always). */
export async function registerWaterMeter(
  input: WaterMeterCreateInput,
  isOnline: boolean = navigator.onLine,
): Promise<WaterMeter> {
  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/water/meters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const created: WaterMeter = await res.json();
        const existing = loadLocalMeters();
        saveLocalMeters([created, ...existing.filter((m) => m.id !== created.id)]);
        return created;
      }
    } catch {
      // Fallback to local registration below
    }
  }

  const localMeter: WaterMeter = {
    id: `meter-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    property_id: input.property_id,
    name: input.name.trim(),
    source: input.source,
    meter_number: input.meter_number?.trim() || null,
    max_reading: input.max_reading ?? null,
    is_active: input.is_active,
    created_at: new Date().toISOString(),
    latest_reading: null,
    latest_reading_period: null,
  };

  const existing = loadLocalMeters();
  saveLocalMeters([localMeter, ...existing]);
  return localMeter;
}

/** Toggle active status or update a water meter. */
export async function toggleWaterMeterActive(
  meterId: string,
  isActive: boolean,
  isOnline: boolean = navigator.onLine,
): Promise<WaterMeter | null> {
  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/water/meters/${meterId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: isActive }),
      });
      if (res.ok) {
        const updated: WaterMeter = await res.json();
        const existing = loadLocalMeters().map((m) => (m.id === meterId ? updated : m));
        saveLocalMeters(existing);
        return updated;
      }
    } catch {
      // Fallback to local update
    }
  }

  let updatedMeter: WaterMeter | null = null;
  const existing = loadLocalMeters().map((m) => {
    if (m.id === meterId) {
      updatedMeter = { ...m, is_active: isActive };
      return updatedMeter;
    }
    return m;
  });
  saveLocalMeters(existing);
  return updatedMeter;
}

/** Load reading history for a property or specific meter. */
export async function fetchWaterReadings(
  propertyId: string = DEFAULT_PROPERTY_ID,
  isOnline: boolean = navigator.onLine,
): Promise<WaterReading[]> {
  const localReadings = loadLocalReadings().filter((r) => r.property_id === propertyId);

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/water/readings?property_id=${encodeURIComponent(propertyId)}`,
      );
      if (res.ok) {
        const remoteReadings: WaterReading[] = await res.json();
        if (remoteReadings.length > 0) {
          saveLocalReadings(remoteReadings);
          return remoteReadings;
        }
      }
    } catch {
      // Fallback to local cache
    }
  }

  return [...localReadings].sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    return pCmp !== 0 ? pCmp : b.created_at.localeCompare(a.created_at);
  });
}

/** Record a monthly water meter reading, validate rollover, persist, and log to Confirmed Ledger. */
export async function recordWaterReading(params: {
  meter: WaterMeter;
  input: WaterReadingCreateInput;
  isOnline: boolean;
}): Promise<WaterReading> {
  const { meter, input, isOnline } = params;

  const calc = calculateWaterVolume({
    previousReading: input.previous_reading,
    currentReading: input.current_reading,
    isRollover: input.is_rollover,
    maxReading: meter.max_reading,
  });

  if (!calc.valid || calc.volumeM3 === null) {
    throw new Error(calc.error || 'Invalid water meter reading.');
  }

  let savedReading: WaterReading | null = null;

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/water/readings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const remote: WaterReading = await res.json();
        savedReading = { ...remote, sync_status: 'synced' };
      } else if (res.status === 422) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.detail || 'Water reading failed validation.');
      }
    } catch (err: any) {
      if (err?.message?.includes('validation') || err?.message?.includes('rollover')) {
        throw err;
      }
      // Network error -> save locally below
    }
  }

  const now = new Date().toISOString();
  if (!savedReading) {
    savedReading = {
      id: `wread-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      submission_id: input.submission_id ?? null,
      property_id: input.property_id,
      meter_id: meter.id,
      meter_name: meter.name,
      period: input.period,
      previous_reading: input.previous_reading,
      current_reading: input.current_reading,
      volume_m3: calc.volumeM3,
      is_rollover: input.is_rollover,
      formula_used: calc.formula,
      notes: input.notes?.trim() || null,
      recorded_by: input.recorded_by?.trim() || 'Hotel Sustainability Rep',
      evidence: input.evidence ?? null,
      created_at: now,
      sync_status: isOnline ? 'synced' : 'queued_offline',
    };
  }

  const existingReadings = loadLocalReadings();
  saveLocalReadings([savedReading, ...existingReadings.filter((r) => r.id !== savedReading!.id)]);

  // Update meter's latest reading locally
  const updatedMeters = loadLocalMeters().map((m) =>
    m.id === meter.id
      ? { ...m, latest_reading: savedReading!.current_reading, latest_reading_period: savedReading!.period }
      : m,
  );
  saveLocalMeters(updatedMeters);

  // Also record into Confirmed Ledger History for unified audit visibility
  const evidenceHash =
    savedReading.evidence?.file_hash || (await computeSha256(JSON.stringify(savedReading)));

  addLedgerEntry({
    id: `water-${savedReading.id}`,
    source: 'manual_entry',
    category: `Water Meter · ${meter.name}`,
    scope: 'Scope 3',
    summaryValue: `${savedReading.volume_m3.toLocaleString()} m³${savedReading.is_rollover ? ' (Rollover)' : ''}`,
    numericValue: savedReading.volume_m3,
    unit: 'm³',
    periodOrDate: savedReading.period.slice(0, 7),
    accountOrRef: meter.meter_number || meter.name,
    submittedBy: savedReading.recorded_by || 'Hotel Sustainability Rep',
    timestamp: savedReading.created_at,
    evidenceHash,
    syncStatus: savedReading.sync_status === 'queued_offline' ? 'queued_offline' : 'synced',
    details: {
      meter_id: meter.id,
      meter_source: meter.source,
      previous_reading: savedReading.previous_reading,
      current_reading: savedReading.current_reading,
      is_rollover: savedReading.is_rollover,
      formula_used: savedReading.formula_used,
      photo_attached: Boolean(savedReading.evidence),
    },
  });

  return savedReading;
}
