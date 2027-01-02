/**
 * Scope 3 Capture Repository & API Service Layer.
 *
 * - Attempts live FastAPI calls (`/api/v1/scope3/food-categories`, `/api/v1/scope3/entries`)
 *   when online.
 * - Handles HTTP rejections (403, 422, 4xx/5xx) explicitly by status code — never falls
 *   through to local pending saves or Confirmed Ledger writes on server rejection.
 * - Queues ONLY genuine network/transport failures (offline, fetch TypeError, AbortError)
 *   as `pending` in a per-property localStorage map, reconciling remote & local rows by ID.
 * - Surfaces localStorage quota/persistence failures explicitly rather than swallowing them.
 * - Keeps starter/demo data strictly separate from empty (`[]`) API responses.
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
import {
  addLedgerEntry,
  computeSha256,
  markScope3LedgerEntrySynced,
} from './ledgerStore';
import { DEFAULT_PROPERTY_ID } from './waterService';

const API_BASE_URL = 'http://localhost:8000/api/v1';
const REQUEST_TIMEOUT_MS = 10_000;

export const ENTRIES_STORAGE_KEY = 'project_arrow_scope3_entries_v1';

/** Typed HTTP error for explicit status-code handling (never treated as offline transport error). */
export class Scope3HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'Scope3HttpError';
    this.status = status;
  }
}

/** Typed storage error surfaced when localStorage persistence fails (e.g., QuotaExceededError). */
export class Scope3StorageError extends Error {
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'Scope3StorageError';
    this.cause = cause;
  }
}

interface Scope3PropertyStore {
  version: 2;
  byProperty: Record<string, Scope3Entry[]>;
}

/** Read-only starter/demo entries — kept strictly separate from live API responses and never written to storage. */
export const DEMO_SCOPE3_ENTRIES: readonly Scope3Entry[] = Object.freeze([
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
]);

function isPendingStatus(status?: Scope3Entry['sync_status']): boolean {
  return status === 'pending' || status === 'queued_offline';
}

/** True ONLY for genuine network/transport failures (fetch TypeError or AbortError timeout). */
export function isNetworkOrTransportError(err: unknown): boolean {
  if (err instanceof Scope3HttpError || err instanceof Scope3StorageError) {
    return false;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  if (err instanceof Error && err.name === 'AbortError') {
    return true;
  }
  return false;
}

/** Read per-property Scope 3 cache from localStorage without ever seeding demo rows into storage. */
export function readScope3Store(): Scope3PropertyStore {
  try {
    const raw = localStorage.getItem(ENTRIES_STORAGE_KEY);
    if (!raw) {
      return { version: 2, byProperty: {} };
    }
    const parsed = JSON.parse(raw);

    // Current per-property schema
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed.byProperty &&
      typeof parsed.byProperty === 'object'
    ) {
      const normalized: Record<string, Scope3Entry[]> = {};
      for (const [propId, list] of Object.entries(parsed.byProperty)) {
        if (Array.isArray(list)) {
          normalized[propId] = list as Scope3Entry[];
        }
      }
      return { version: 2, byProperty: normalized };
    }

    // Backward-compatible read of legacy flat array format -> partition by property_id
    if (Array.isArray(parsed)) {
      const byProperty: Record<string, Scope3Entry[]> = {};
      for (const item of parsed as Scope3Entry[]) {
        if (!item || typeof item !== 'object' || !item.property_id) continue;
        if (!byProperty[item.property_id]) byProperty[item.property_id] = [];
        byProperty[item.property_id].push(item);
      }
      return { version: 2, byProperty };
    }

    return { version: 2, byProperty: {} };
  } catch {
    return { version: 2, byProperty: {} };
  }
}

/** Persist the per-property Scope 3 store; explicitly surfaces quota/persistence errors. */
function writeScope3Store(store: Scope3PropertyStore): void {
  try {
    localStorage.setItem(ENTRIES_STORAGE_KEY, JSON.stringify(store));
  } catch (err: unknown) {
    throw new Scope3StorageError(
      'Unable to save Scope 3 entry to local browser storage (storage quota may be exceeded). Remove or compress large receipt photos and try again.',
      err,
    );
  }
}

function sortNewestFirst(entries: Scope3Entry[]): Scope3Entry[] {
  return [...entries].sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    return pCmp !== 0 ? pCmp : b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Reconcile authoritative remote entries with local cached/pending entries for a single property.
 * - Remote entries are marked `synced` and indexed by stable `id`.
 * - Local `pending` / `queued_offline` entries not yet confirmed by the server are preserved.
 * - If a previously pending `id` is now returned by the server, the remote synced record wins.
 */
export function reconcilePropertyEntries(
  localEntries: Scope3Entry[],
  remoteEntries: Scope3Entry[],
): Scope3Entry[] {
  const byId = new Map<string, Scope3Entry>();
  const localById = new Map<string, Scope3Entry>();
  for (const local of localEntries) {
    localById.set(local.id, local);
  }

  const syncedClientIds = new Set<string>();
  const syncedOperationIds = new Set<string>();

  for (const remote of remoteEntries) {
    const existingLocal = localById.get(remote.id);
    const merged: Scope3Entry = {
      ...remote,
      client_id: remote.client_id ?? existingLocal?.client_id ?? remote.operation_id ?? undefined,
      operation_id: remote.operation_id ?? existingLocal?.operation_id ?? undefined,
      sync_status: 'synced',
    };
    byId.set(remote.id, merged);
    if (merged.client_id) {
      syncedClientIds.add(merged.client_id);
    }
    if (merged.operation_id) {
      syncedOperationIds.add(merged.operation_id);
    }
  }

  for (const local of localEntries) {
    const localClientId = local.client_id ?? local.id;
    const localOpId = local.operation_id ?? local.client_id ?? local.id;
    if (
      isPendingStatus(local.sync_status) &&
      !byId.has(local.id) &&
      !syncedClientIds.has(localClientId) &&
      !syncedOperationIds.has(localOpId)
    ) {
      byId.set(local.id, local);
    }
  }

  return sortNewestFirst(Array.from(byId.values()));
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

async function extractHttpErrorDetail(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      return body.detail.trim();
    }
  } catch {
    // Non-JSON error body
  }
  return fallback;
}

function buildHttpError(status: number, detail: string): Scope3HttpError {
  if (status === 401) {
    return new Scope3HttpError(
      401,
      detail || 'Authentication required. Please sign in to access Scope 3 records.',
    );
  }
  if (status === 403) {
    return new Scope3HttpError(
      403,
      detail || 'Access denied: you do not have permission for this property.',
    );
  }
  if (status === 422) {
    return new Scope3HttpError(
      422,
      detail || 'Please check the Scope 3 entry values and try again.',
    );
  }
  return new Scope3HttpError(status, detail || `Request failed with HTTP ${status}.`);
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

function generateOperationId(category: Scope3EntryCreateInput['category']): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `s3-${category}-${crypto.randomUUID()}`;
  }
  return `s3-${category}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Public alias used by multi-item batch helpers (`scope3ReceiptOcr.ts`). */
export const generateScope3OperationId = generateOperationId;

function buildPendingLocalEntry(
  input: Scope3EntryCreateInput,
  foodCategories: FoodCategoryItem[],
  operationId: string,
): Scope3Entry {
  const now = new Date().toISOString();
  const id = operationId;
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
      client_id: operationId,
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
      cost_lkr: input.cost_lkr != null ? Math.round(input.cost_lkr * 100) / 100 : null,
      notes,
      recorded_by: recordedBy,
      evidence: input.evidence ?? null,
      created_at: now,
      sync_status: 'pending',
    };
  }

  if (input.category === 'waste') {
    const qty = Math.round((input.weight_kg || 0) * 10000) / 10000;
    const contractor = input.contractor_name?.trim() || null;
    const streamLabel = getWasteStreamLabel(input.waste_stream);
    const routeLabel = getDisposalRouteLabel(input.disposal_route);

    return {
      id,
      client_id: operationId,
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
      sync_status: 'pending',
    };
  }

  if (input.category === 'laundry') {
    const qty = Math.round((input.linen_weight_kg || 0) * 10000) / 10000;
    const vendor = input.vendor_name?.trim() || '';

    return {
      id,
      client_id: operationId,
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
      sync_status: 'pending',
    };
  }

  // transport
  const qty = Math.round((input.distance_km || 0) * 10000) / 10000;
  const modeLabel = getTransportTypeLabel(input.transport_type);
  const fuelLabel = getVehicleFuelLabel(input.vehicle_fuel);

  return {
    id,
    client_id: operationId,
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
    sync_status: 'pending',
  };
}

/** Fetch Sri Lankan hotel food categories (API-first with starter catalog fallback). */
export async function fetchFoodCategories(
  isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true,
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

export interface FetchScope3EntriesOptions {
  /**
   * Explicitly opt in to read-only demo rows ONLY when offline/unreachable AND
   * no local records exist. Never used for successful (`200 OK`) empty API responses.
   */
  allowDemoFallback?: boolean;
}

export interface FetchScope3EntriesResult {
  entries: Scope3Entry[];
  fromBackend: boolean;
  isDemo: boolean;
}

/**
 * Load Scope 3 entries for a property:
 * - Reconciles fetched server rows with local pending entries by stable ID.
 * - Preserves cached/pending entries belonging to all other properties.
 * - Keeps an empty (`[]`) 200 API response strictly distinct from demo rows.
 */
export async function fetchScope3Entries(
  propertyId: string = DEFAULT_PROPERTY_ID,
  isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true,
  options: FetchScope3EntriesOptions = {},
): Promise<FetchScope3EntriesResult> {
  const store = readScope3Store();
  const localForProperty = store.byProperty[propertyId] ?? [];

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/scope3/entries?property_id=${encodeURIComponent(propertyId)}`,
      );
      if (res.ok) {
        const remoteEntries: Scope3Entry[] = await res.json();
        const safeRemote = Array.isArray(remoteEntries) ? remoteEntries : [];
        const reconciled = reconcilePropertyEntries(localForProperty, safeRemote);

        const nextStore: Scope3PropertyStore = {
          version: 2,
          byProperty: {
            ...store.byProperty,
            [propertyId]: reconciled,
          },
        };
        writeScope3Store(nextStore);

        return {
          entries: reconciled,
          fromBackend: true,
          isDemo: false,
        };
      }

      // Explicit HTTP error handling (e.g., 403 cross-property denied)
      const detail = await extractHttpErrorDetail(res, '');
      throw buildHttpError(res.status, detail);
    } catch (err: unknown) {
      if (!isNetworkOrTransportError(err)) {
        throw err;
      }
      // Genuine network/transport failure -> fall back to per-property local store
    }
  }

  if (localForProperty.length > 0) {
    return {
      entries: sortNewestFirst(localForProperty),
      fromBackend: false,
      isDemo: false,
    };
  }

  if (options.allowDemoFallback) {
    const demoForProperty = DEMO_SCOPE3_ENTRIES.filter((e) => e.property_id === propertyId);
    return {
      entries: sortNewestFirst(demoForProperty),
      fromBackend: false,
      isDemo: demoForProperty.length > 0,
    };
  }

  return {
    entries: [],
    fromBackend: false,
    isDemo: false,
  };
}

/**
 * Validate, persist, and log a Scope 3 entry:
 * - On HTTP rejection (403, 422, 4xx/5xx): throws Scope3HttpError without creating
 *   any local pending entry or Confirmed Ledger record.
 * - On genuine network/transport error or offline: queues locally with `sync_status: 'pending'`.
 * - Surfaces localStorage quota/persistence errors explicitly before reporting save success.
 */
export async function createScope3Entry(params: {
  input: Scope3EntryCreateInput;
  foodCategories: FoodCategoryItem[];
  isOnline: boolean;
}): Promise<Scope3Entry> {
  const { input, foodCategories, isOnline } = params;

  validateScope3Input(input, foodCategories);

  // Generate a stable operation_id BEFORE the first POST attempt so lost-response retries are idempotent
  const operationId = input.operation_id?.trim() || generateOperationId(input.category);
  const requestPayload: Scope3EntryCreateInput = {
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
        body: JSON.stringify(requestPayload),
      });

      if (res.ok) {
        const remote: Scope3Entry = await res.json();
        savedEntry = {
          ...remote,
          client_id: operationId,
          operation_id: remote.operation_id ?? operationId,
          sync_status: 'synced',
        };
      } else {
        const detail = await extractHttpErrorDetail(res, '');
        throw buildHttpError(res.status, detail);
      }
    } catch (err: unknown) {
      // Never swallow HTTP rejections or unexpected errors into offline queue
      if (!isNetworkOrTransportError(err)) {
        throw err;
      }
      // Genuine transport failure -> fall through to local pending queue with the SAME operationId
    }
  }

  if (!savedEntry) {
    savedEntry = buildPendingLocalEntry(requestPayload, foodCategories, operationId);
  }

  // Persist into per-property local store FIRST; quota/write errors propagate before ledger or success
  const store = readScope3Store();
  const previousStoreSnapshot: Scope3PropertyStore = {
    version: 2,
    byProperty: { ...store.byProperty },
  };
  const targetPropertyId = savedEntry.property_id;
  const existingForProperty = store.byProperty[targetPropertyId] ?? [];
  const updatedForProperty = sortNewestFirst([
    savedEntry,
    ...existingForProperty.filter((e) => e.id !== savedEntry!.id),
  ]);

  writeScope3Store({
    version: 2,
    byProperty: {
      ...store.byProperty,
      [targetPropertyId]: updatedForProperty,
    },
  });

  // Record into Confirmed Ledger History; roll back local Scope 3 store if ledger persistence fails
  const evidenceHash =
    savedEntry.evidence?.file_hash || (await computeSha256(JSON.stringify(savedEntry)));
  const categoryPrefix = SCOPE3_CATEGORY_LABELS[savedEntry.category];
  const clientCorrelationId = savedEntry.client_id ?? savedEntry.id;
  const isEntryPending = isPendingStatus(savedEntry.sync_status);

  try {
    addLedgerEntry(
      {
        id: `scope3-${clientCorrelationId}`,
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
        syncStatus: isEntryPending ? 'queued_offline' : 'synced',
        details: {
          managed_sync: 'scope3',
          scope3_client_id: clientCorrelationId,
          server_entry_id: isEntryPending ? undefined : savedEntry.id,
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
      },
      { throwOnStorageError: true },
    );
  } catch (err: unknown) {
    try {
      writeScope3Store(previousStoreSnapshot);
    } catch {
      // Best-effort rollback when storage itself is full
    }
    throw new Scope3StorageError(
      'Unable to record Scope 3 entry in Confirmed Ledger (browser storage quota may be exceeded). Remove or compress large receipt photos and try again.',
      err,
    );
  }

  return savedEntry;
}

/** Reconstruct the backend POST payload from a locally queued Scope 3 entry. */
export function toCreateInputFromPendingEntry(entry: Scope3Entry): Scope3EntryCreateInput {
  const operationId = entry.operation_id ?? entry.client_id ?? entry.id;
  const base: Scope3EntryCreateInput = {
    property_id: entry.property_id,
    operation_id: operationId,
    submission_id: entry.submission_id ?? null,
    category: entry.category,
    period: entry.period,
    notes: entry.notes ?? null,
    recorded_by: entry.recorded_by ?? null,
    evidence: entry.evidence ?? null,
  };

  if (entry.category === 'food') {
    return {
      ...base,
      food_category_id: entry.food_category_id ?? null,
      quantity_kg: entry.quantity,
      supplier: entry.supplier ?? null,
      cost_lkr: entry.cost_lkr ?? null,
    };
  }
  if (entry.category === 'waste') {
    return {
      ...base,
      waste_stream: entry.waste_stream ?? null,
      disposal_route: entry.disposal_route ?? null,
      weight_kg: entry.quantity,
      contractor_name: entry.contractor_name ?? null,
    };
  }
  if (entry.category === 'laundry') {
    return {
      ...base,
      linen_weight_kg: entry.quantity,
      vendor_name: entry.vendor_name ?? null,
    };
  }
  return {
    ...base,
    transport_type: entry.transport_type ?? null,
    vehicle_fuel: entry.vehicle_fuel ?? null,
    distance_km: entry.quantity,
    passenger_count: entry.passenger_count ?? null,
  };
}

export interface Scope3SyncErrorItem {
  entryId: string;
  propertyId: string;
  status?: number;
  message: string;
}

export interface Scope3SyncResult {
  attempted: number;
  synced: number;
  failed: number;
  errors: Scope3SyncErrorItem[];
}

/** Count locally queued Scope 3 entries awaiting server acknowledgement. */
export function countPendingScope3Entries(propertyId?: string): number {
  const store = readScope3Store();
  if (propertyId) {
    return (store.byProperty[propertyId] ?? []).filter((e) => isPendingStatus(e.sync_status)).length;
  }
  return Object.values(store.byProperty).reduce(
    (sum, list) => sum + list.filter((e) => isPendingStatus(e.sync_status)).length,
    0,
  );
}

let activeScope3SyncPromise: Promise<Scope3SyncResult> | null = null;

/**
 * Ack-based replay for locally queued Scope 3 entries:
 * - Sends each pending entry to `POST /api/v1/scope3/entries`.
 * - ONLY on a `2xx` server acknowledgement transitions BOTH stores:
 *     1. `scope3Service` store (`pending` -> `synced`, updated with authoritative server ID)
 *     2. `ledgerStore` (`queued_offline` -> `synced`, matched in-place by client correlation ID)
 * - On non-2xx HTTP responses (`401`, `403`, `422`, `500`) or network/transport errors,
 *   leaves BOTH stores un-promoted with zero duplicates.
 * - Safe and idempotent to call repeatedly after previous syncs succeed.
 */
export async function syncPendingScope3Entries(
  options: { propertyId?: string; isOnline?: boolean } = {},
): Promise<Scope3SyncResult> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) {
    return { attempted: 0, synced: 0, failed: 0, errors: [] };
  }

  if (activeScope3SyncPromise) {
    return activeScope3SyncPromise;
  }

  const runSync = async (): Promise<Scope3SyncResult> => {
    const initialStore = readScope3Store();
    const targetProperties = options.propertyId
      ? [options.propertyId]
      : Object.keys(initialStore.byProperty);

    const pendingQueue: Scope3Entry[] = [];
    for (const propId of targetProperties) {
      const list = initialStore.byProperty[propId] ?? [];
      const pendingForProp = list
        .filter((e) => isPendingStatus(e.sync_status))
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      pendingQueue.push(...pendingForProp);
    }

    if (pendingQueue.length === 0) {
      return { attempted: 0, synced: 0, failed: 0, errors: [] };
    }

    let synced = 0;
    let failed = 0;
    const errors: Scope3SyncErrorItem[] = [];

    for (const pendingEntry of pendingQueue) {
      const payload = toCreateInputFromPendingEntry(pendingEntry);
      const operationId = payload.operation_id ?? pendingEntry.client_id ?? pendingEntry.id;

      let remote: Scope3Entry;
      try {
        const res = await fetchWithTimeout(`${API_BASE_URL}/scope3/entries`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': operationId,
          },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const detail = await extractHttpErrorDetail(res, '');
          const httpErr = buildHttpError(res.status, detail);
          failed += 1;
          errors.push({
            entryId: pendingEntry.id,
            propertyId: pendingEntry.property_id,
            status: res.status,
            message: httpErr.message,
          });
          continue;
        }

        remote = (await res.json()) as Scope3Entry;
      } catch (err: unknown) {
        failed += 1;
        errors.push({
          entryId: pendingEntry.id,
          propertyId: pendingEntry.property_id,
          message:
            err instanceof Error
              ? err.message
              : 'Network error while syncing pending Scope 3 entry.',
        });
        continue;
      }

      const clientId = pendingEntry.client_id ?? pendingEntry.id;
      const confirmedEntry: Scope3Entry = {
        ...remote,
        client_id: clientId,
        operation_id: remote.operation_id ?? operationId,
        sync_status: 'synced',
      };

      const latestStore = readScope3Store();
      const previousSnapshot: Scope3PropertyStore = {
        version: 2,
        byProperty: { ...latestStore.byProperty },
      };
      const propList = latestStore.byProperty[pendingEntry.property_id] ?? [];
      const deduplicated = propList.filter(
        (e) =>
          e.id !== pendingEntry.id &&
          e.id !== confirmedEntry.id &&
          (e.client_id ?? e.id) !== clientId &&
          (e.operation_id == null || e.operation_id !== operationId),
      );
      const nextPropList = sortNewestFirst([confirmedEntry, ...deduplicated]);

      try {
        writeScope3Store({
          version: 2,
          byProperty: {
            ...latestStore.byProperty,
            [pendingEntry.property_id]: nextPropList,
          },
        });

        markScope3LedgerEntrySynced({
          clientEntryId: clientId,
          serverEntryId: confirmedEntry.id,
          syncedAt: confirmedEntry.created_at,
          evidenceHash: confirmedEntry.evidence?.file_hash,
          throwOnStorageError: true,
        });

        synced += 1;
      } catch (storageErr: unknown) {
        try {
          writeScope3Store(previousSnapshot);
        } catch {
          // Best-effort rollback
        }
        failed += 1;
        errors.push({
          entryId: pendingEntry.id,
          propertyId: pendingEntry.property_id,
          message:
            storageErr instanceof Error
              ? storageErr.message
              : 'Unable to update local storage after server sync.',
        });
      }
    }

    return {
      attempted: pendingQueue.length,
      synced,
      failed,
      errors,
    };
  };

  activeScope3SyncPromise = runSync().finally(() => {
    activeScope3SyncPromise = null;
  });

  return activeScope3SyncPromise;
}
