/**
 * Scope 3 Capture Repository & API Service Layer.
 *
 * - Attempts live FastAPI calls (`/api/v1/scope3/food-categories`, `/api/v1/scope3/entries`)
 *   when online.
 * - Persists locally in localStorage as an automatic offline / fallback store so
 *   the module works end-to-end even when the backend or Postgres is unavailable.
 * - Records every saved entry into Confirmed Ledger History with a SHA-256 hash.
 */

import {
  FoodCategoryItem,
  getDisposalRouteLabel,
  getTransportTypeLabel,
  getVehicleFuelLabel,
  getWasteStreamLabel,
  SCOPE3_CATEGORY_LABELS,
  Scope3Entry,
  Scope3EntryCreateInput,
  STARTER_FOOD_CATEGORIES,
} from '../types/scope3';
import { addLedgerEntry, computeSha256 } from './ledgerStore';
import { DEFAULT_PROPERTY_ID } from './waterService';

const API_BASE_URL = 'http://localhost:8000/api/v1';
const REQUEST_TIMEOUT_MS = 10_000;

const ENTRIES_STORAGE_KEY = 'project_arrow_scope3_entries_v1';

const DEFAULT_DEMO_ENTRIES: Scope3Entry[] = [
  {
    id: 's3-demo-food-01',
    property_id: DEFAULT_PROPERTY_ID,
    category: 'food',
    period: '2026-10-01',
    quantity: 120,
    unit: 'kg',
    display_label: 'White & Red Rice',
    sub_label: 'Tissamaharama Agro Traders',
    estimated_co2e_kg: 324,
    food_category_id: 1,
    food_category_name: 'White & Red Rice',
    supplier: 'Tissamaharama Agro Traders',
    cost_lkr: 28800,
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-28T09:15:00.000Z',
    sync_status: 'synced',
  },
  {
    id: 's3-demo-waste-02',
    property_id: DEFAULT_PROPERTY_ID,
    category: 'waste',
    period: '2026-10-01',
    quantity: 215,
    unit: 'kg',
    display_label: 'Organic / Kitchen Waste',
    sub_label: 'Composting · On-Site Compost Pit',
    waste_stream: 'organic',
    disposal_route: 'composting',
    contractor_name: 'On-Site Compost Pit',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-29T16:40:00.000Z',
    sync_status: 'synced',
  },
  {
    id: 's3-demo-transport-03',
    property_id: DEFAULT_PROPERTY_ID,
    category: 'transport',
    period: '2026-10-01',
    quantity: 340,
    unit: 'km',
    display_label: 'Safari Jeep',
    sub_label: 'Diesel · 14 guests',
    transport_type: 'safari_jeep',
    vehicle_fuel: 'diesel',
    passenger_count: 14,
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-30T18:10:00.000Z',
    sync_status: 'synced',
  },
];

function loadLocalEntries(): Scope3Entry[] {
  try {
    const raw = localStorage.getItem(ENTRIES_STORAGE_KEY);
    if (!raw) {
      saveLocalEntries(DEFAULT_DEMO_ENTRIES);
      return DEFAULT_DEMO_ENTRIES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_DEMO_ENTRIES;
  } catch {
    return DEFAULT_DEMO_ENTRIES;
  }
}

function saveLocalEntries(entries: Scope3Entry[]): void {
  try {
    localStorage.setItem(ENTRIES_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors gracefully
  }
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

function sortNewestFirst(entries: Scope3Entry[]): Scope3Entry[] {
  return [...entries].sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    return pCmp !== 0 ? pCmp : b.created_at.localeCompare(a.created_at);
  });
}

function validateScope3Input(
  input: Scope3EntryCreateInput,
  foodCategories: FoodCategoryItem[],
): void {
  if (!input.period) {
    throw new Error('Please select a billing month.');
  }

  if (input.category === 'food') {
    const cat = foodCategories.find((c) => c.id === input.food_category_id);
    if (!cat) {
      throw new Error('Please select a valid food category.');
    }
    if (input.quantity_kg == null || !Number.isFinite(input.quantity_kg) || input.quantity_kg <= 0) {
      throw new Error('Food purchase quantity must be greater than zero.');
    }
    if (input.cost_lkr != null && (!Number.isFinite(input.cost_lkr) || input.cost_lkr < 0)) {
      throw new Error('Cost (LKR) cannot be negative.');
    }
  } else if (input.category === 'waste') {
    if (!input.waste_stream) {
      throw new Error('Please select a waste type.');
    }
    if (!input.disposal_route) {
      throw new Error('Please select a disposal method.');
    }
    if (input.weight_kg == null || !Number.isFinite(input.weight_kg) || input.weight_kg <= 0) {
      throw new Error('Waste weight must be greater than zero.');
    }
  } else if (input.category === 'laundry') {
    if (
      input.linen_weight_kg == null ||
      !Number.isFinite(input.linen_weight_kg) ||
      input.linen_weight_kg <= 0
    ) {
      throw new Error('Linen weight must be greater than zero.');
    }
    if (!input.vendor_name?.trim()) {
      throw new Error('Please enter the laundry vendor name.');
    }
  } else if (input.category === 'transport') {
    if (!input.transport_type) {
      throw new Error('Please select a guest transport type.');
    }
    if (!input.vehicle_fuel) {
      throw new Error('Please select a vehicle fuel type.');
    }
    if (input.distance_km == null || !Number.isFinite(input.distance_km) || input.distance_km <= 0) {
      throw new Error('Distance (km) must be greater than zero.');
    }
    if (
      input.passenger_count != null &&
      (!Number.isInteger(input.passenger_count) || input.passenger_count <= 0)
    ) {
      throw new Error('Passenger count must be a whole number greater than zero.');
    }
  }
}

export function generateScope3OperationId(category: Scope3EntryCreateInput['category']): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `s3op-${category}-${crypto.randomUUID()}`;
  }
  return `s3op-${category}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildLocalEntry(
  input: Scope3EntryCreateInput,
  foodCategories: FoodCategoryItem[],
  isOnline: boolean,
  operationId: string,
): Scope3Entry {
  const now = new Date().toISOString();
  const id = `s3-${input.category}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const syncStatus: 'synced' | 'queued_offline' = isOnline ? 'synced' : 'queued_offline';
  const recordedBy = input.recorded_by?.trim() || 'Hotel Sustainability Rep';
  const notes = input.notes?.trim() || null;

  if (input.category === 'food') {
    const cat =
      foodCategories.find((c) => c.id === input.food_category_id) || STARTER_FOOD_CATEGORIES[0];
    const qty = Math.round((input.quantity_kg || 0) * 10000) / 10000;
    const estCo2e = Math.round(qty * cat.default_factor_kg_co2e * 10000) / 10000;
    const supplier = input.supplier?.trim() || null;

    return {
      id,
      operation_id: operationId,
      property_id: input.property_id,
      submission_id: input.submission_id ?? null,
      category: 'food',
      period: input.period,
      quantity: qty,
      unit: 'kg',
      display_label: cat.name,
      sub_label: supplier || 'Food Purchase',
      estimated_co2e_kg: estCo2e,
      food_category_id: cat.id,
      food_category_name: cat.name,
      supplier,
      cost_lkr:
        input.cost_lkr != null ? Math.round(input.cost_lkr * 100) / 100 : null,
      notes,
      recorded_by: recordedBy,
      evidence: input.evidence ?? null,
      created_at: now,
      sync_status: syncStatus,
    };
  }

  if (input.category === 'waste') {
    const qty = Math.round((input.weight_kg || 0) * 10000) / 10000;
    const contractor = input.contractor_name?.trim() || null;
    const streamLabel = getWasteStreamLabel(input.waste_stream);
    const routeLabel = getDisposalRouteLabel(input.disposal_route);

    return {
      id,
      operation_id: operationId,
      property_id: input.property_id,
      submission_id: input.submission_id ?? null,
      category: 'waste',
      period: input.period,
      quantity: qty,
      unit: 'kg',
      display_label: streamLabel,
      sub_label: contractor ? `${routeLabel} · ${contractor}` : routeLabel,
      waste_stream: input.waste_stream ?? null,
      disposal_route: input.disposal_route ?? null,
      contractor_name: contractor,
      notes,
      recorded_by: recordedBy,
      evidence: input.evidence ?? null,
      created_at: now,
      sync_status: syncStatus,
    };
  }

  if (input.category === 'laundry') {
    const qty = Math.round((input.linen_weight_kg || 0) * 10000) / 10000;
    const vendor = input.vendor_name?.trim() || '';

    return {
      id,
      operation_id: operationId,
      property_id: input.property_id,
      submission_id: input.submission_id ?? null,
      category: 'laundry',
      period: input.period,
      quantity: qty,
      unit: 'kg',
      display_label: 'Outsourced Laundry',
      sub_label: vendor,
      vendor_name: vendor,
      notes,
      recorded_by: recordedBy,
      evidence: input.evidence ?? null,
      created_at: now,
      sync_status: syncStatus,
    };
  }

  // transport
  const qty = Math.round((input.distance_km || 0) * 10000) / 10000;
  const modeLabel = getTransportTypeLabel(input.transport_type);
  const fuelLabel = getVehicleFuelLabel(input.vehicle_fuel);

  return {
    id,
    operation_id: operationId,
    property_id: input.property_id,
    submission_id: input.submission_id ?? null,
    category: 'transport',
    period: input.period,
    quantity: qty,
    unit: 'km',
    display_label: modeLabel,
    sub_label: input.passenger_count
      ? `${fuelLabel} · ${input.passenger_count} guests`
      : fuelLabel,
    transport_type: input.transport_type ?? null,
    vehicle_fuel: input.vehicle_fuel ?? null,
    passenger_count: input.passenger_count ?? null,
    notes,
    recorded_by: recordedBy,
    evidence: input.evidence ?? null,
    created_at: now,
    sync_status: syncStatus,
  };
}

/** Fetch Sri Lankan hotel food categories (API-first with starter catalog fallback). */
export async function fetchFoodCategories(
  isOnline: boolean = navigator.onLine,
): Promise<FoodCategoryItem[]> {
  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/scope3/food-categories`);
      if (res.ok) {
        const items: FoodCategoryItem[] = await res.json();
        if (Array.isArray(items) && items.length > 0) {
          return items;
        }
      }
    } catch {
      // Fall back to starter catalog
    }
  }
  return STARTER_FOOD_CATEGORIES;
}

/** Load Scope 3 entries for a property (API-first with automatic localStorage fallback). */
export async function fetchScope3Entries(
  propertyId: string = DEFAULT_PROPERTY_ID,
  isOnline: boolean = navigator.onLine,
): Promise<{ entries: Scope3Entry[]; fromBackend: boolean }> {
  const localEntries = loadLocalEntries().filter((e) => e.property_id === propertyId);

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/scope3/entries?property_id=${encodeURIComponent(propertyId)}`,
      );
      if (res.ok) {
        const remoteEntries: Scope3Entry[] = await res.json();
        if (remoteEntries.length > 0) {
          const merged = sortNewestFirst(remoteEntries);
          saveLocalEntries(merged);
          return { entries: merged, fromBackend: true };
        }
      }
    } catch {
      // Fall back to local cache seamlessly
    }
  }

  return {
    entries: sortNewestFirst(localEntries),
    fromBackend: false,
  };
}

/** Validate, save (API-first + localStorage fallback), and log a Scope 3 entry to Confirmed Ledger. */
export async function createScope3Entry(params: {
  input: Scope3EntryCreateInput;
  foodCategories: FoodCategoryItem[];
  isOnline: boolean;
}): Promise<Scope3Entry> {
  const { input, foodCategories, isOnline } = params;

  validateScope3Input(input, foodCategories);

  const operationId =
    input.operation_id?.trim() || generateScope3OperationId(input.category);
  const payloadWithOperationId: Scope3EntryCreateInput = {
    ...input,
    operation_id: operationId,
  };

  let savedEntry: Scope3Entry | null = null;

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/scope3/entries`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': operationId,
        },
        body: JSON.stringify(payloadWithOperationId),
      });
      if (res.ok) {
        const remote: Scope3Entry = await res.json();
        savedEntry = {
          ...remote,
          operation_id: remote.operation_id ?? operationId,
          sync_status: 'synced',
        };
      } else if (res.status === 422) {
        const errBody = await res.json().catch(() => null);
        const detail =
          typeof errBody?.detail === 'string'
            ? errBody.detail
            : 'Please check the Scope 3 entry values and try again.';
        throw new Error(detail);
      }
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        (err.message.includes('greater than zero') ||
          err.message.includes('negative') ||
          err.message.includes('required') ||
          err.message.includes('check the Scope 3'))
      ) {
        throw err;
      }
      // Network error -> save locally below
    }
  }

  if (!savedEntry) {
    savedEntry = buildLocalEntry(
      payloadWithOperationId,
      foodCategories,
      isOnline,
      operationId,
    );
  }

  const existing = loadLocalEntries();
  saveLocalEntries(
    sortNewestFirst([savedEntry, ...existing.filter((e) => e.id !== savedEntry!.id)]),
  );

  // Record into Confirmed Ledger History for unified audit visibility
  const evidenceHash =
    savedEntry.evidence?.file_hash || (await computeSha256(JSON.stringify(savedEntry)));

  const categoryPrefix = SCOPE3_CATEGORY_LABELS[savedEntry.category];

  addLedgerEntry({
    id: `scope3-${savedEntry.id}`,
    source: 'manual_entry',
    category: `${categoryPrefix} · ${savedEntry.display_label}`,
    scope: 'Scope 3',
    summaryValue: `${savedEntry.quantity.toLocaleString()} ${savedEntry.unit}`,
    numericValue: savedEntry.quantity,
    unit: savedEntry.unit,
    periodOrDate: savedEntry.period.slice(0, 7),
    accountOrRef:
      savedEntry.supplier ||
      savedEntry.contractor_name ||
      savedEntry.vendor_name ||
      savedEntry.sub_label ||
      undefined,
    submittedBy: savedEntry.recorded_by || 'Hotel Sustainability Rep',
    timestamp: savedEntry.created_at,
    evidenceHash,
    syncStatus: savedEntry.sync_status === 'queued_offline' ? 'queued_offline' : 'synced',
    details: {
      scope3_category: savedEntry.category,
      display_label: savedEntry.display_label,
      sub_label: savedEntry.sub_label,
      estimated_co2e_kg: savedEntry.estimated_co2e_kg,
      cost_lkr: savedEntry.cost_lkr,
      waste_stream: savedEntry.waste_stream,
      disposal_route: savedEntry.disposal_route,
      transport_type: savedEntry.transport_type,
      vehicle_fuel: savedEntry.vehicle_fuel,
      passenger_count: savedEntry.passenger_count,
      photo_attached: Boolean(savedEntry.evidence),
      notes: savedEntry.notes,
    },
  });

  return savedEntry;
}
