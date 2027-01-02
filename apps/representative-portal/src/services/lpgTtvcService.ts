/**
 * LPG Cylinder Entry & TTVC Excel Validation/Import Service Layer.
 *
 * - Explicit HTTP status-code error handling via `LpgTtvcHttpError` (never falls
 *   through to local saves, fingerprints, or Confirmed Ledger entries on 4xx/5xx).
 * - Ack-based sync: marks records/imports as `synced` ONLY after a 2xx server
 *   acknowledgement, never based on `navigator.onLine`.
 * - Genuine transport/network failures (offline, fetch TypeError, AbortError timeout)
 *   are queued as `pending` per property without prematurely recording fingerprints,
 *   so retries succeed cleanly once connectivity returns and confirm to Confirmed
 *   Ledger History exactly once after server acknowledgement.
 * - Per-property localStorage partitioning with ID-based reconciliation, explicit
 *   quota/persistence error propagation (`LpgTtvcStorageError`), and strict
 *   separation between successful empty (`[]`) API results and read-only demo data.
 */

import {
  LpgEntry,
  LpgEntryCreateInput,
  TtvcImportRequest,
  TtvcImportResponse,
  TtvcRawRowInput,
  TtvcRowIssue,
  TtvcValidatedRow,
  TtvcValidateRequest,
  TtvcValidateResponse,
} from '../types/lpgTtvc';
import {
  addLedgerEntries,
  addLedgerEntry,
  computeSha256,
  LedgerEntry,
  markLpgLedgerEntrySynced,
} from './ledgerStore';
import { DEFAULT_PROPERTY_ID } from './waterService';

const API_BASE_URL = 'http://localhost:8000/api/v1';
const REQUEST_TIMEOUT_MS = 10_000;

export const LPG_STORAGE_KEY = 'project_arrow_lpg_entries_v1';
export const TTVC_IMPORTED_KEYS_STORAGE = 'project_arrow_ttvc_imported_keys_v1';
export const TTVC_PENDING_IMPORTS_STORAGE_KEY = 'project_arrow_ttvc_pending_imports_v1';

/** Typed HTTP error for explicit non-2xx status-code handling. */
export class LpgTtvcHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'LpgTtvcHttpError';
    this.status = status;
  }
}

/** Typed storage error surfaced whenever localStorage quota/persistence fails. */
export class LpgTtvcStorageError extends Error {
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'LpgTtvcStorageError';
    this.cause = cause;
  }
}

interface LpgPropertyStore {
  version: 2;
  byProperty: Record<string, LpgEntry[]>;
}

interface TtvcFingerprintStore {
  version: 2;
  byProperty: Record<string, string[]>;
}

export interface PendingTtvcImportJob {
  /** Unique stable job identifier for this queued sheet/row batch. */
  job_id: string;
  /** Backward-compatible alias equal to `job_id`. */
  id: string;
  property_id: string;
  /** Deterministic content signature of this specific batch's rows. */
  batch_signature: string;
  request: TtvcImportRequest;
  preview_outcome: TtvcImportResponse;
  queued_at: string;
  sync_status: 'pending';
}

function generateUniqueId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 6)}`;
}

interface TtvcPendingImportsStore {
  version: 2;
  byProperty: Record<string, PendingTtvcImportJob[]>;
}

/** Read-only demo LPG entries — kept strictly separate from live API responses and never persisted to storage. */
export const DEMO_LPG_ENTRIES: readonly LpgEntry[] = Object.freeze([
  {
    id: 'lpg-demo-01',
    property_id: DEFAULT_PROPERTY_ID,
    period: '2026-10-01',
    cylinder_size_kg: 37.5,
    cylinder_count: 6,
    total_weight_kg: 225,
    unit: 'kg',
    supplier: 'Litro Gas Commercial',
    cost_lkr: 74500,
    invoice_ref: 'LG-2026-1042',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-25T11:20:00.000Z',
    sync_status: 'synced',
  },
  {
    id: 'lpg-demo-02',
    property_id: DEFAULT_PROPERTY_ID,
    period: '2026-10-01',
    cylinder_size_kg: 12.5,
    cylinder_count: 4,
    total_weight_kg: 50,
    unit: 'kg',
    supplier: 'LAUGFS Gas Dealer',
    cost_lkr: 15200,
    invoice_ref: 'LF-2026-0891',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-28T15:10:00.000Z',
    sync_status: 'synced',
  },
]);

function isPendingStatus(status?: LpgEntry['sync_status']): boolean {
  return status === 'pending' || status === 'queued_offline';
}

/** True ONLY for genuine network/transport errors (fetch TypeError or AbortError timeout). */
export function isNetworkOrTransportError(err: unknown): boolean {
  if (err instanceof LpgTtvcHttpError || err instanceof LpgTtvcStorageError) {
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
    // Non-JSON error response
  }
  return fallback;
}

function buildHttpError(status: number, detail: string): LpgTtvcHttpError {
  if (status === 401) {
    return new LpgTtvcHttpError(
      401,
      detail || 'Authentication required. Please sign in to access LPG & TTVC records.',
    );
  }
  if (status === 403) {
    return new LpgTtvcHttpError(
      403,
      detail || 'Access denied: you do not have permission for this property.',
    );
  }
  if (status === 409) {
    return new LpgTtvcHttpError(
      409,
      detail || 'Idempotency conflict: a different LPG entry was already recorded with this operation key.',
    );
  }
  if (status === 422) {
    return new LpgTtvcHttpError(
      422,
      detail || 'Request failed validation. Please verify your entries and try again.',
    );
  }
  return new LpgTtvcHttpError(status, detail || `Server rejected request (HTTP ${status}).`);
}

// ---------------------------------------------------------------------------
// LPG Cylinder Per-Property Storage & API
// ---------------------------------------------------------------------------

/** Read per-property LPG store without ever seeding demo rows into localStorage. */
export function readLpgStore(): LpgPropertyStore {
  try {
    const raw = localStorage.getItem(LPG_STORAGE_KEY);
    if (!raw) {
      return { version: 2, byProperty: {} };
    }
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed.byProperty &&
      typeof parsed.byProperty === 'object'
    ) {
      const normalized: Record<string, LpgEntry[]> = {};
      for (const [propId, list] of Object.entries(parsed.byProperty)) {
        if (Array.isArray(list)) {
          normalized[propId] = list as LpgEntry[];
        }
      }
      return { version: 2, byProperty: normalized };
    }
    // Backward-compatible read of legacy flat array -> partition by property_id
    if (Array.isArray(parsed)) {
      const byProperty: Record<string, LpgEntry[]> = {};
      for (const item of parsed as LpgEntry[]) {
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

/** Persist per-property LPG store; explicitly surfaces quota/persistence errors. */
function writeLpgStore(store: LpgPropertyStore): void {
  try {
    localStorage.setItem(LPG_STORAGE_KEY, JSON.stringify(store));
  } catch (err: unknown) {
    throw new LpgTtvcStorageError(
      'Unable to save LPG entry to local browser storage (storage quota may be exceeded). Remove or compress large receipt photos and try again.',
      err,
    );
  }
}

function sortLpgNewestFirst(entries: LpgEntry[]): LpgEntry[] {
  return [...entries].sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    return pCmp !== 0 ? pCmp : b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Reconcile fetched remote LPG rows with local cached/pending rows for a single property.
 * - Remote entries are authoritative for synced rows (`sync_status: 'synced'`).
 * - Local `pending` / `queued_offline` entries not yet confirmed on the server are preserved.
 * - When a pending entry's stable ID appears in remote rows, the synced server copy wins.
 */
export function reconcileLpgEntries(
  localEntries: LpgEntry[],
  remoteEntries: LpgEntry[],
): LpgEntry[] {
  const byId = new Map<string, LpgEntry>();
  const localById = new Map<string, LpgEntry>();
  const localByOperationId = new Map<string, LpgEntry>();
  for (const local of localEntries) {
    localById.set(local.id, local);
    const localOpId = local.operation_id ?? local.client_id;
    if (localOpId) {
      localByOperationId.set(localOpId, local);
    }
  }

  const syncedClientIds = new Set<string>();
  const syncedOperationIds = new Set<string>();

  for (const remote of remoteEntries) {
    const existingLocal =
      localById.get(remote.id) ??
      (remote.operation_id ? localByOperationId.get(remote.operation_id) : undefined);
    const merged: LpgEntry = {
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

  return sortLpgNewestFirst(Array.from(byId.values()));
}

function validateLpgInput(input: LpgEntryCreateInput): void {
  if (!input.period) {
    throw new Error('Please select a billing month.');
  }
  if (!Number.isFinite(input.cylinder_size_kg) || input.cylinder_size_kg <= 0) {
    throw new Error('Cylinder size (kg) must be greater than zero.');
  }
  if (input.cylinder_size_kg > 5000) {
    throw new Error('Cylinder size exceeds realistic limits (max 5,000 kg).');
  }
  if (!Number.isInteger(input.cylinder_count) || input.cylinder_count <= 0) {
    throw new Error('Cylinder count must be a whole number greater than zero.');
  }
  if (input.cost_lkr != null && (!Number.isFinite(input.cost_lkr) || input.cost_lkr < 0)) {
    throw new Error('Total cost (LKR) cannot be negative.');
  }
}

export interface FetchLpgEntriesOptions {
  /** Opt in to read-only demo data ONLY when offline/unreachable AND local cache is empty. */
  allowDemoFallback?: boolean;
}

export interface FetchLpgEntriesResult {
  entries: LpgEntry[];
  fromBackend: boolean;
  isDemo: boolean;
}

/**
 * Load LPG cylinder entries for a property:
 * - Reconciles fetched rows with local pending rows by stable ID without dropping
 *   pending records or touching other properties.
 * - Keeps a successful empty (`[]`) API response strictly distinct from demo rows.
 */
export async function fetchLpgEntries(
  propertyId: string = DEFAULT_PROPERTY_ID,
  isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true,
  options: FetchLpgEntriesOptions = {},
): Promise<FetchLpgEntriesResult> {
  const store = readLpgStore();
  const localForProperty = store.byProperty[propertyId] ?? [];

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/lpg/entries?property_id=${encodeURIComponent(propertyId)}`,
      );
      if (res.ok) {
        const remoteEntries: LpgEntry[] = await res.json();
        const safeRemote = Array.isArray(remoteEntries) ? remoteEntries : [];
        const reconciled = reconcileLpgEntries(localForProperty, safeRemote);

        writeLpgStore({
          version: 2,
          byProperty: {
            ...store.byProperty,
            [propertyId]: reconciled,
          },
        });

        return { entries: reconciled, fromBackend: true, isDemo: false };
      }

      const detail = await extractHttpErrorDetail(res, '');
      throw buildHttpError(res.status, detail);
    } catch (err: unknown) {
      if (!isNetworkOrTransportError(err)) {
        throw err;
      }
      // Genuine transport failure -> fall back to per-property local store
    }
  }

  if (localForProperty.length > 0) {
    return {
      entries: sortLpgNewestFirst(localForProperty),
      fromBackend: false,
      isDemo: false,
    };
  }

  if (options.allowDemoFallback) {
    const demoForProperty = DEMO_LPG_ENTRIES.filter((e) => e.property_id === propertyId);
    return {
      entries: sortLpgNewestFirst(demoForProperty),
      fromBackend: false,
      isDemo: demoForProperty.length > 0,
    };
  }

  return { entries: [], fromBackend: false, isDemo: false };
}

/**
 * Validate, persist, and log an LPG entry:
 * - Rejects non-2xx server responses with `LpgTtvcHttpError` (no local save, no ledger write).
 * - Marks `sync_status: 'synced'` ONLY after a 2xx server acknowledgement.
 * - Queues genuine transport failures or offline saves as `sync_status: 'pending'`.
 * - Surfaces `localStorage` quota failures via `LpgTtvcStorageError` before reporting success.
 */
export async function createLpgEntry(params: {
  input: LpgEntryCreateInput;
  isOnline: boolean;
}): Promise<LpgEntry> {
  const { input, isOnline } = params;

  validateLpgInput(input);

  // Generate a stable operation_id BEFORE the first POST attempt so lost-response retries are idempotent
  const operationId = input.operation_id?.trim() || generateUniqueId('lpg-op');
  const requestPayload: LpgEntryCreateInput = {
    ...input,
    operation_id: operationId,
  };

  let saved: LpgEntry | null = null;
  let serverAcknowledged = false;

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/lpg/entries`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': operationId,
        },
        body: JSON.stringify(requestPayload),
      });
      if (res.ok) {
        const remote: LpgEntry = await res.json();
        saved = {
          ...remote,
          client_id: operationId,
          operation_id: remote.operation_id ?? operationId,
          sync_status: 'synced',
        };
        serverAcknowledged = true;
      } else {
        const detail = await extractHttpErrorDetail(res, '');
        throw buildHttpError(res.status, detail);
      }
    } catch (err: unknown) {
      if (!isNetworkOrTransportError(err)) {
        throw err;
      }
      // Genuine network/transport failure -> fall through to pending local entry with the SAME operationId
    }
  }

  if (!saved) {
    const sizeKg = Math.round(requestPayload.cylinder_size_kg * 10000) / 10000;
    const totalWeightKg = Math.round(sizeKg * requestPayload.cylinder_count * 10000) / 10000;
    saved = {
      id: operationId,
      client_id: operationId,
      operation_id: operationId,
      property_id: requestPayload.property_id,
      submission_id: requestPayload.submission_id ?? null,
      period: requestPayload.period,
      cylinder_size_kg: sizeKg,
      cylinder_count: requestPayload.cylinder_count,
      total_weight_kg: totalWeightKg,
      unit: 'kg',
      supplier: requestPayload.supplier?.trim() || null,
      cost_lkr:
        requestPayload.cost_lkr != null ? Math.round(requestPayload.cost_lkr * 100) / 100 : null,
      invoice_ref: requestPayload.invoice_ref?.trim() || null,
      notes: requestPayload.notes?.trim() || null,
      recorded_by: requestPayload.recorded_by?.trim() || 'Hotel Sustainability Rep',
      evidence: requestPayload.evidence ?? null,
      created_at: new Date().toISOString(),
      sync_status: 'pending',
    };
  }

  // Persist into per-property local store FIRST so quota errors fail loudly before ledger/success
  const store = readLpgStore();
  const previousStoreSnapshot: LpgPropertyStore = {
    version: 2,
    byProperty: { ...store.byProperty },
  };
  const targetProp = saved.property_id;
  const existingForProp = store.byProperty[targetProp] ?? [];
  writeLpgStore({
    version: 2,
    byProperty: {
      ...store.byProperty,
      [targetProp]: sortLpgNewestFirst([
        saved,
        ...existingForProp.filter((e) => e.id !== saved!.id),
      ]),
    },
  });

  const evidenceHash =
    saved.evidence?.file_hash || (await computeSha256(JSON.stringify(saved)));
  const clientCorrelationId = saved.client_id ?? saved.id;

  try {
    addLedgerEntry(
      {
        id: `lpg-${clientCorrelationId}`,
        source: 'manual_entry',
        category: `LPG Cylinders (${saved.cylinder_size_kg} kg)`,
        scope: 'Scope 1',
        summaryValue: `${saved.total_weight_kg.toLocaleString()} kg (${saved.cylinder_count} × ${saved.cylinder_size_kg} kg)`,
        numericValue: saved.total_weight_kg,
        unit: 'kg',
        periodOrDate: saved.period.slice(0, 7),
        accountOrRef:
          saved.invoice_ref ||
          saved.supplier ||
          `${saved.cylinder_count} × ${saved.cylinder_size_kg} kg cylinders`,
        submittedBy: saved.recorded_by || 'Hotel Sustainability Rep',
        timestamp: saved.created_at,
        evidenceHash,
        syncStatus: serverAcknowledged ? 'synced' : 'queued_offline',
        details: {
          managed_sync: 'lpg',
          lpg_client_id: clientCorrelationId,
          server_entry_id: serverAcknowledged ? saved.id : undefined,
          cylinder_size_kg: saved.cylinder_size_kg,
          cylinder_count: saved.cylinder_count,
          total_weight_kg: saved.total_weight_kg,
          supplier: saved.supplier,
          cost_lkr: saved.cost_lkr,
          invoice_ref: saved.invoice_ref,
          photo_attached: Boolean(saved.evidence),
          notes: saved.notes,
        },
      },
      { throwOnStorageError: true },
    );
  } catch (err: unknown) {
    try {
      writeLpgStore(previousStoreSnapshot);
    } catch {
      // Best-effort rollback when browser storage is full
    }
    throw new LpgTtvcStorageError(
      'Unable to record LPG entry in Confirmed Ledger (browser storage quota may be exceeded). Remove or compress large receipt photos and try again.',
      err,
    );
  }

  return saved;
}

/** Reconstruct the backend POST payload from a locally queued LPG entry. */
export function toLpgCreateInputFromPendingEntry(entry: LpgEntry): LpgEntryCreateInput {
  return {
    property_id: entry.property_id,
    operation_id: entry.operation_id ?? entry.client_id ?? entry.id,
    submission_id: entry.submission_id ?? null,
    period: entry.period,
    cylinder_size_kg: entry.cylinder_size_kg,
    cylinder_count: entry.cylinder_count,
    supplier: entry.supplier ?? null,
    cost_lkr: entry.cost_lkr ?? null,
    invoice_ref: entry.invoice_ref ?? null,
    notes: entry.notes ?? null,
    recorded_by: entry.recorded_by ?? null,
    evidence: entry.evidence ?? null,
  };
}

export interface LpgSyncErrorItem {
  entryId: string;
  propertyId: string;
  status?: number;
  message: string;
}

export interface LpgSyncResult {
  attempted: number;
  synced: number;
  failed: number;
  errors: LpgSyncErrorItem[];
}

/** Count locally queued LPG entries awaiting server acknowledgement. */
export function countPendingLpgEntries(propertyId?: string): number {
  const store = readLpgStore();
  if (propertyId) {
    return (store.byProperty[propertyId] ?? []).filter((e) => isPendingStatus(e.sync_status)).length;
  }
  return Object.values(store.byProperty).reduce(
    (sum, list) => sum + list.filter((e) => isPendingStatus(e.sync_status)).length,
    0,
  );
}

let activeLpgSyncPromise: Promise<LpgSyncResult> | null = null;

/**
 * Ack-based dual-store replay for queued LPG entries:
 * - Sends each pending entry to `POST /api/v1/lpg/entries`.
 * - ONLY on a `2xx` server acknowledgement transitions BOTH stores:
 *     1. `lpgTtvcService` store (`pending` -> `synced`, updated with authoritative server ID)
 *     2. `ledgerStore` (`queued_offline` -> `synced`, correlated in-place by client ID)
 * - On non-2xx HTTP responses (`401`, `403`, `422`, `500`) or network/transport failures,
 *   leaves BOTH stores un-promoted with zero duplicates.
 * - Safe and idempotent on repeat calls (zero duplicate LPG or Confirmed Ledger rows).
 */
export async function syncPendingLpgEntries(
  options: { propertyId?: string; isOnline?: boolean } = {},
): Promise<LpgSyncResult> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) {
    return { attempted: 0, synced: 0, failed: 0, errors: [] };
  }

  if (activeLpgSyncPromise) {
    return activeLpgSyncPromise;
  }

  const runSync = async (): Promise<LpgSyncResult> => {
    const initialStore = readLpgStore();
    const targetProperties = options.propertyId
      ? [options.propertyId]
      : Object.keys(initialStore.byProperty);

    const pendingQueue: LpgEntry[] = [];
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
    const errors: LpgSyncErrorItem[] = [];

    for (const pendingEntry of pendingQueue) {
      const operationId = pendingEntry.operation_id ?? pendingEntry.client_id ?? pendingEntry.id;
      const payload = toLpgCreateInputFromPendingEntry(pendingEntry);

      let remote: LpgEntry;
      try {
        const res = await fetchWithTimeout(`${API_BASE_URL}/lpg/entries`, {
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

        remote = (await res.json()) as LpgEntry;
      } catch (err: unknown) {
        failed += 1;
        errors.push({
          entryId: pendingEntry.id,
          propertyId: pendingEntry.property_id,
          message:
            err instanceof Error
              ? err.message
              : 'Network error while syncing pending LPG entry.',
        });
        continue;
      }

      const clientId = pendingEntry.client_id ?? pendingEntry.id;
      const confirmedEntry: LpgEntry = {
        ...remote,
        client_id: clientId,
        operation_id: remote.operation_id ?? operationId,
        sync_status: 'synced',
      };

      const latestStore = readLpgStore();
      const previousSnapshot: LpgPropertyStore = {
        version: 2,
        byProperty: { ...latestStore.byProperty },
      };
      const propList = latestStore.byProperty[pendingEntry.property_id] ?? [];
      const deduplicated = propList.filter(
        (e) =>
          e.id !== pendingEntry.id &&
          e.id !== confirmedEntry.id &&
          (e.client_id ?? e.id) !== clientId &&
          (e.operation_id == null || e.operation_id !== confirmedEntry.operation_id),
      );
      const nextPropList = sortLpgNewestFirst([confirmedEntry, ...deduplicated]);

      try {
        writeLpgStore({
          version: 2,
          byProperty: {
            ...latestStore.byProperty,
            [pendingEntry.property_id]: nextPropList,
          },
        });

        markLpgLedgerEntrySynced({
          clientEntryId: clientId,
          serverEntryId: confirmedEntry.id,
          syncedAt: confirmedEntry.created_at,
          evidenceHash: confirmedEntry.evidence?.file_hash,
          throwOnStorageError: true,
        });

        synced += 1;
      } catch (storageErr: unknown) {
        try {
          writeLpgStore(previousSnapshot);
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

  activeLpgSyncPromise = runSync().finally(() => {
    activeLpgSyncPromise = null;
  });

  return activeLpgSyncPromise;
}

// ---------------------------------------------------------------------------
// TTVC Validation & Ack-Based Import
// ---------------------------------------------------------------------------

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const CATEGORY_HEADER_KEYS = ['category', 'utility', 'source', 'type', 'activity', 'item'];
const PERIOD_HEADER_KEYS = ['month', 'period', 'date', 'year'];
const QUANTITY_HEADER_KEYS = [
  'quantity',
  'qty',
  'usage',
  'consumption',
  'kwh',
  'm3',
  'kg',
  'liters',
  'litres',
  'amount',
  'value',
];

function inferScopeLocal(category: string, unit: string): 'Scope 1' | 'Scope 2' | 'Scope 3' {
  const combined = `${category} ${unit}`.toUpperCase();
  if (
    combined.includes('FUEL') ||
    combined.includes('LPG') ||
    combined.includes('DIESEL') ||
    combined.includes('PETROL') ||
    combined.includes('GENERATOR') ||
    combined.includes('GAS')
  ) {
    return 'Scope 1';
  }
  if (
    combined.includes('ELECTRICITY') ||
    combined.includes('KWH') ||
    combined.includes('UTILITIES · ELECTRICITY') ||
    combined.includes('GRID')
  ) {
    return 'Scope 2';
  }
  return 'Scope 3';
}

function normalizePeriodLocal(raw?: string | null): string | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
  if (iso) {
    const year = parseInt(iso[1], 10);
    const month = parseInt(iso[2], 10);
    const day = iso[3] ? parseInt(iso[3], 10) : 1;
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  const ym = text.match(/^(\d{4})\s+([A-Za-z]{3,9})$/);
  if (ym) {
    const year = parseInt(ym[1], 10);
    const month = MONTH_NAME_TO_NUM[ym[2].slice(0, 3).toLowerCase()];
    if (month && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  const my = text.match(/^([A-Za-z]{3,9})[\s\-/]+(\d{4})$/);
  if (my) {
    const month = MONTH_NAME_TO_NUM[my[1].slice(0, 3).toLowerCase()];
    const year = parseInt(my[2], 10);
    if (month && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

function parseNumericLocal(raw?: number | string | null): {
  value: number | null;
  missing: boolean;
} {
  if (raw === null || raw === undefined) return { value: null, missing: true };
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { value: raw, missing: false } : { value: null, missing: false };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) return { value: null, missing: true };
  const cleaned = trimmed.replace(/,/g, '');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return { value: null, missing: false };
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? { value: num, missing: false } : { value: null, missing: false };
}

function detectMissingColumnsLocal(headers: string[]): string[] {
  if (headers.length === 0) return [];
  const lowered = headers.map((h) => h.trim().toLowerCase()).filter(Boolean);
  const missing: string[] = [];
  if (!lowered.some((h) => CATEGORY_HEADER_KEYS.some((k) => h.includes(k)))) {
    missing.push('Category');
  }
  if (!lowered.some((h) => PERIOD_HEADER_KEYS.some((k) => h.includes(k)))) {
    missing.push('Period / Billing Month');
  }
  if (!lowered.some((h) => QUANTITY_HEADER_KEYS.some((k) => h.includes(k)))) {
    missing.push('Quantity / Value');
  }
  return missing;
}

export function readImportedFingerprintsStore(): TtvcFingerprintStore {
  try {
    const raw = localStorage.getItem(TTVC_IMPORTED_KEYS_STORAGE);
    if (!raw) return { version: 2, byProperty: {} };
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed.byProperty &&
      typeof parsed.byProperty === 'object'
    ) {
      const normalized: Record<string, string[]> = {};
      for (const [propId, list] of Object.entries(parsed.byProperty)) {
        if (Array.isArray(list)) normalized[propId] = list as string[];
      }
      return { version: 2, byProperty: normalized };
    }
    // Backward-compatible migration of legacy flat fingerprint array
    if (Array.isArray(parsed)) {
      const byProperty: Record<string, string[]> = {};
      for (const fp of parsed) {
        if (typeof fp !== 'string') continue;
        const propId = fp.split('|')[0] || DEFAULT_PROPERTY_ID;
        if (!byProperty[propId]) byProperty[propId] = [];
        byProperty[propId].push(fp);
      }
      return { version: 2, byProperty };
    }
    return { version: 2, byProperty: {} };
  } catch {
    return { version: 2, byProperty: {} };
  }
}

function writeImportedFingerprintsStore(store: TtvcFingerprintStore): void {
  try {
    localStorage.setItem(TTVC_IMPORTED_KEYS_STORAGE, JSON.stringify(store));
  } catch (err: unknown) {
    throw new LpgTtvcStorageError(
      'Unable to save TTVC import fingerprints to local browser storage (storage quota may be exceeded).',
      err,
    );
  }
}

/** Compute a deterministic signature for a specific TTVC import batch (distinct across sheets/row selections). */
export function computeTtvcBatchSignature(request: TtvcImportRequest): string {
  const rowTokens = request.rows
    .map((r) =>
      [
        r.row_number,
        (r.period ?? '').trim(),
        (r.property ?? '').trim().toLowerCase(),
        (r.category ?? '').trim().toLowerCase(),
        (r.unit ?? '').trim().toLowerCase(),
        r.quantity == null ? '' : String(r.quantity).trim(),
        r.cost_lkr == null ? '' : String(r.cost_lkr).trim(),
      ].join('~'),
    )
    .sort();
  return JSON.stringify({
    property_id: request.property_id,
    file_name: request.file_name,
    file_hash: request.file_hash ?? null,
    is_matrix_format: request.is_matrix_format,
    rows: rowTokens,
  });
}

export function readPendingTtvcImportsStore(): TtvcPendingImportsStore {
  try {
    const raw = localStorage.getItem(TTVC_PENDING_IMPORTS_STORAGE_KEY);
    if (!raw) return { version: 2, byProperty: {} };
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.byProperty &&
      typeof parsed.byProperty === 'object'
    ) {
      const normalized: Record<string, PendingTtvcImportJob[]> = {};
      for (const [propId, list] of Object.entries(parsed.byProperty)) {
        if (!Array.isArray(list)) continue;
        normalized[propId] = (list as Array<Partial<PendingTtvcImportJob>>)
          .filter((item): item is PendingTtvcImportJob => Boolean(item && item.request))
          .map((item) => {
            const stableId = item.job_id || item.id || generateUniqueId('ttvc-pending');
            return {
              ...item,
              job_id: stableId,
              id: stableId,
              property_id: item.property_id || propId,
              batch_signature: item.batch_signature || computeTtvcBatchSignature(item.request),
              sync_status: 'pending' as const,
            };
          });
      }
      return { version: 2, byProperty: normalized };
    }
    return { version: 2, byProperty: {} };
  } catch {
    return { version: 2, byProperty: {} };
  }
}

function writePendingTtvcImportsStore(store: TtvcPendingImportsStore): void {
  try {
    localStorage.setItem(TTVC_PENDING_IMPORTS_STORAGE_KEY, JSON.stringify(store));
  } catch (err: unknown) {
    throw new LpgTtvcStorageError(
      'Unable to queue pending TTVC import in local browser storage (storage quota may be exceeded).',
      err,
    );
  }
}

function buildRowFingerprint(
  propertyId: string,
  period: string,
  category: string,
  unit: string | null | undefined,
  quantity: number,
): string {
  return [
    propertyId,
    period,
    category.toLowerCase(),
    (unit || '').toLowerCase(),
    (Math.round(quantity * 10000) / 10000).toString(),
  ].join('|');
}

/** Local mirror of POST /api/v1/ttvc/validate for offline fallback. */
export function validateTtvcRowsLocal(request: TtvcValidateRequest): TtvcValidateResponse {
  const missingColumns = request.is_matrix_format
    ? []
    : detectMissingColumnsLocal(request.headers);

  const fpStore = readImportedFingerprintsStore();
  const previouslyImported = new Set(fpStore.byProperty[request.property_id] ?? []);
  const seenInBatch = new Map<string, number>();

  const allRows: TtvcValidatedRow[] = [];
  const validRows: TtvcValidatedRow[] = [];
  const invalidRows: TtvcValidatedRow[] = [];

  for (const raw of request.rows as TtvcRawRowInput[]) {
    const issues: TtvcRowIssue[] = [];
    const rowNum = raw.row_number;

    for (const col of missingColumns) {
      issues.push({
        row_number: rowNum,
        field: col.toLowerCase(),
        code: 'missing_column',
        message: `Missing required column: ${col}.`,
      });
    }

    const category = (raw.category || '').trim();
    if (!category) {
      issues.push({
        row_number: rowNum,
        field: 'category',
        code: 'missing_required',
        message: 'Category is required.',
      });
    }

    const rawPeriod = (raw.period || '').trim();
    const normalizedPeriod = normalizePeriodLocal(rawPeriod);
    if (!normalizedPeriod) {
      issues.push({
        row_number: rowNum,
        field: 'period',
        code: 'invalid_period',
        message: rawPeriod
          ? `Invalid billing month '${rawPeriod}' (expected YYYY-MM).`
          : 'Billing month / period is required.',
      });
    }

    const { value: parsedQty, missing: qtyMissing } = parseNumericLocal(raw.quantity);
    if (qtyMissing) {
      issues.push({
        row_number: rowNum,
        field: 'quantity',
        code: 'missing_required',
        message: 'Quantity value is required.',
      });
    } else if (parsedQty === null) {
      issues.push({
        row_number: rowNum,
        field: 'quantity',
        code: 'non_numeric',
        message: `Quantity '${raw.quantity}' is not a valid number.`,
      });
    } else if (parsedQty < 0) {
      issues.push({
        row_number: rowNum,
        field: 'quantity',
        code: 'negative_value',
        message: `Quantity cannot be negative (${parsedQty}).`,
      });
    }

    const { value: parsedCost, missing: costMissing } = parseNumericLocal(raw.cost_lkr);
    if (!costMissing) {
      if (parsedCost === null) {
        issues.push({
          row_number: rowNum,
          field: 'cost_lkr',
          code: 'non_numeric',
          message: `Cost '${raw.cost_lkr}' is not a valid number.`,
        });
      } else if (parsedCost < 0) {
        issues.push({
          row_number: rowNum,
          field: 'cost_lkr',
          code: 'negative_value',
          message: `Cost (LKR) cannot be negative (${parsedCost}).`,
        });
      }
    }

    const unit = (raw.unit || '').trim() || null;
    const property = (raw.property || '').trim() || null;

    if (normalizedPeriod && category && parsedQty !== null && parsedQty >= 0) {
      const batchKey = buildRowFingerprint(
        request.property_id,
        normalizedPeriod,
        category,
        unit,
        parsedQty,
      );
      if (seenInBatch.has(batchKey)) {
        issues.push({
          row_number: rowNum,
          field: 'row',
          code: 'duplicate_row',
          message: `Duplicate entry matching row ${seenInBatch.get(batchKey)}.`,
        });
      } else {
        seenInBatch.set(batchKey, rowNum);
      }

      if (previouslyImported.has(batchKey)) {
        issues.push({
          row_number: rowNum,
          field: 'row',
          code: 'already_imported',
          message: 'This entry was already imported previously for this property.',
        });
      }
    }

    const scope: 'Scope 1' | 'Scope 2' | 'Scope 3' =
      raw.scope === 'Scope 1' || raw.scope === 'Scope 2' || raw.scope === 'Scope 3'
        ? raw.scope
        : inferScopeLocal(category, unit || '');

    let displayValue = '—';
    if (parsedQty !== null) {
      const formatted = Number.isInteger(parsedQty)
        ? parsedQty.toLocaleString()
        : parsedQty.toLocaleString(undefined, { maximumFractionDigits: 2 });
      displayValue = unit ? `${formatted} ${unit}` : formatted;
    } else if (raw.quantity !== null && raw.quantity !== undefined && String(raw.quantity).trim()) {
      displayValue = String(raw.quantity).trim();
    }

    const validatedRow: TtvcValidatedRow = {
      row_number: rowNum,
      is_valid: issues.length === 0,
      period: normalizedPeriod || rawPeriod || '—',
      property,
      category: category || '—',
      quantity: parsedQty !== null ? Math.round(parsedQty * 10000) / 10000 : null,
      unit,
      cost_lkr: parsedCost !== null ? Math.round(parsedCost * 100) / 100 : null,
      scope,
      display_value: displayValue,
      errors: issues,
      raw_details: raw.raw_details || {},
    };

    allRows.push(validatedRow);
    if (validatedRow.is_valid) validRows.push(validatedRow);
    else invalidRows.push(validatedRow);
  }

  return {
    property_id: request.property_id,
    file_name: request.file_name,
    total_rows: allRows.length,
    valid_count: validRows.length,
    invalid_count: invalidRows.length,
    missing_columns: missingColumns,
    valid_rows: validRows,
    invalid_rows: invalidRows,
    all_rows: allRows,
  };
}

/** Validate parsed TTVC rows via backend API (throws LpgTtvcHttpError on 4xx/5xx; falls back locally ONLY on transport errors). */
export async function validateTtvcRows(
  request: TtvcValidateRequest,
  isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true,
): Promise<{ result: TtvcValidateResponse; fromBackend: boolean }> {
  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/ttvc/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (res.ok) {
        const remote: TtvcValidateResponse = await res.json();
        return { result: remote, fromBackend: true };
      }

      const detail = await extractHttpErrorDetail(res, '');
      throw buildHttpError(res.status, detail);
    } catch (err: unknown) {
      if (!isNetworkOrTransportError(err)) {
        throw err;
      }
      // Genuine transport failure -> fall back to local validation
    }
  }

  return { result: validateTtvcRowsLocal(request), fromBackend: false };
}

/**
 * Commit valid TTVC rows with strict server-acknowledgement semantics:
 * - Non-2xx HTTP responses (403, 422, 500, etc.) throw `LpgTtvcHttpError` immediately
 *   with ZERO local fingerprints recorded and ZERO Confirmed Ledger entries written.
 * - Genuine transport failures (offline / fetch TypeError / AbortError timeout) queue
 *   the batch as `pending` in `TTVC_PENDING_IMPORTS_STORAGE_KEY` WITHOUT recording
 *   fingerprints or prematurely confirming to the ledger, so retries are never blocked.
 * - Upon 2xx server acknowledgement, records fingerprints, removes matching pending jobs,
 *   and confirms accepted rows to Confirmed Ledger History exactly once (`syncStatus: 'synced'`).
 */
export async function importTtvcRows(params: {
  request: TtvcImportRequest;
  isOnline: boolean;
  /** Optional stable pending job ID when retrying a queued import batch. */
  pendingJobId?: string;
}): Promise<TtvcImportResponse> {
  const { request, isOnline, pendingJobId } = params;

  let outcome: TtvcImportResponse | null = null;
  let serverAcknowledged = false;

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/ttvc/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (res.ok) {
        const remote: TtvcImportResponse = await res.json();
        outcome = { ...remote, sync_status: 'synced' };
        serverAcknowledged = true;
      } else {
        const detail = await extractHttpErrorDetail(res, '');
        throw buildHttpError(res.status, detail);
      }
    } catch (err: unknown) {
      if (!isNetworkOrTransportError(err)) {
        throw err;
      }
      // Genuine transport failure (TypeError / AbortError timeout) -> queue as pending below
    }
  }

  // Offline or transport timeout: queue as `pending` WITHOUT recording fingerprints or confirming to ledger
  if (!serverAcknowledged || !outcome) {
    const localVal = validateTtvcRowsLocal(request);
    if (!request.skip_invalid && localVal.invalid_count > 0) {
      throw new LpgTtvcHttpError(
        422,
        `Import rejected: ${localVal.invalid_count} row(s) failed validation.`,
      );
    }
    if (localVal.valid_count === 0) {
      throw new LpgTtvcHttpError(
        422,
        'No valid rows available to import. Please fix the flagged errors.',
      );
    }

    const pendingStore = readPendingTtvcImportsStore();
    const existingPending = pendingStore.byProperty[request.property_id] ?? [];

    // If retrying an already-queued job_id while still unreachable, keep that exact job without duplicating it
    if (pendingJobId) {
      const existingJob = existingPending.find(
        (j) => j.job_id === pendingJobId || j.id === pendingJobId,
      );
      if (existingJob) {
        return existingJob.preview_outcome;
      }
    }

    const stableJobId = pendingJobId || generateUniqueId('ttvc-pending');
    const nowIso = new Date().toISOString();
    const pendingOutcome: TtvcImportResponse = {
      import_job_id: stableJobId,
      property_id: request.property_id,
      file_name: request.file_name,
      file_hash: request.file_hash ?? null,
      status: 'pending',
      sync_status: 'pending',
      rows_imported: localVal.valid_count,
      rows_skipped: localVal.invalid_count,
      imported_rows: localVal.valid_rows,
      skipped_rows: localVal.invalid_rows,
      error_summary: localVal.invalid_rows.flatMap((r) => r.errors),
      imported_by: request.imported_by,
      completed_at: nowIso,
    };

    const newJob: PendingTtvcImportJob = {
      job_id: stableJobId,
      id: stableJobId,
      property_id: request.property_id,
      batch_signature: computeTtvcBatchSignature(request),
      request,
      preview_outcome: pendingOutcome,
      queued_at: nowIso,
      sync_status: 'pending',
    };

    writePendingTtvcImportsStore({
      version: 2,
      byProperty: {
        ...pendingStore.byProperty,
        [request.property_id]: [
          newJob,
          ...existingPending.filter((j) => j.job_id !== stableJobId && j.id !== stableJobId),
        ],
      },
    });

    return pendingOutcome;
  }

  // Server acknowledged (`201 Created`): persist per-property fingerprints & clear ONLY this exact job_id
  const fpStore = readImportedFingerprintsStore();
  const previousFpSnapshot: TtvcFingerprintStore = {
    version: 2,
    byProperty: { ...fpStore.byProperty },
  };
  const propFps = new Set(fpStore.byProperty[request.property_id] ?? []);
  for (const row of outcome.imported_rows) {
    if (row.quantity != null) {
      propFps.add(
        buildRowFingerprint(
          request.property_id,
          row.period,
          row.category,
          row.unit,
          row.quantity,
        ),
      );
    }
  }
  writeImportedFingerprintsStore({
    version: 2,
    byProperty: {
      ...fpStore.byProperty,
      [request.property_id]: Array.from(propFps),
    },
  });

  // Clear ONLY the exact acknowledged job_id (never wipe other queued sheet/row batches from the same workbook)
  const pendingStore = readPendingTtvcImportsStore();
  const previousPendingSnapshot: TtvcPendingImportsStore = {
    version: 2,
    byProperty: { ...pendingStore.byProperty },
  };
  const propPending = pendingStore.byProperty[request.property_id] ?? [];
  let jobIdToRemove: string | null = pendingJobId ?? null;

  if (!jobIdToRemove && propPending.length > 0) {
    const currentSignature = computeTtvcBatchSignature(request);
    const exactMatch = propPending.find((job) => job.batch_signature === currentSignature);
    if (exactMatch) {
      jobIdToRemove = exactMatch.job_id;
    }
  }

  if (jobIdToRemove && propPending.length > 0) {
    const remaining = propPending.filter(
      (job) => job.job_id !== jobIdToRemove && job.id !== jobIdToRemove,
    );
    if (remaining.length !== propPending.length) {
      try {
        writePendingTtvcImportsStore({
          version: 2,
          byProperty: {
            ...pendingStore.byProperty,
            [request.property_id]: remaining,
          },
        });
      } catch (err: unknown) {
        try {
          writeImportedFingerprintsStore(previousFpSnapshot);
        } catch {
          // Best-effort rollback
        }
        throw err;
      }
    }
  }

  // Confirm accepted rows into Confirmed Ledger History exactly once after server acknowledgement
  const fileHash =
    outcome.file_hash || (await computeSha256(`${outcome.file_name}-${outcome.completed_at}`));
  const timestamp = outcome.completed_at || new Date().toISOString();

  const ledgerEntries: LedgerEntry[] = outcome.imported_rows.map((row, idx) => ({
    id: `excel-${fileHash.slice(0, 8)}-${row.row_number}-${idx}-${Date.now()}`,
    source: 'excel_import',
    category: row.category,
    scope: row.scope,
    summaryValue: row.display_value,
    numericValue: row.quantity ?? undefined,
    unit: row.unit ?? undefined,
    periodOrDate: row.period,
    accountOrRef: row.property ? `${row.property} • ${outcome!.file_name}` : outcome!.file_name,
    submittedBy: outcome!.imported_by,
    timestamp,
    evidenceHash: fileHash,
    syncStatus: 'synced',
    details: {
      ...row.raw_details,
      managed_sync: 'ttvc',
      row_number: row.row_number,
      cost_lkr: row.cost_lkr,
      import_job_id: outcome!.import_job_id,
    },
  }));

  try {
    addLedgerEntries(ledgerEntries, { throwOnStorageError: true });
  } catch (err: unknown) {
    try {
      writeImportedFingerprintsStore(previousFpSnapshot);
      writePendingTtvcImportsStore(previousPendingSnapshot);
    } catch {
      // Best-effort rollback
    }
    throw new LpgTtvcStorageError(
      'Unable to record imported TTVC rows in Confirmed Ledger (browser storage quota may be exceeded).',
      err,
    );
  }

  return outcome;
}

export interface TtvcSyncErrorItem {
  jobId: string;
  propertyId: string;
  fileName: string;
  status?: number;
  message: string;
}

export interface TtvcSyncResult {
  attempted: number;
  synced: number;
  failed: number;
  errors: TtvcSyncErrorItem[];
}

/** Count locally queued TTVC import jobs awaiting server acknowledgement. */
export function countPendingTtvcImports(propertyId?: string): number {
  const store = readPendingTtvcImportsStore();
  if (propertyId) {
    return (store.byProperty[propertyId] ?? []).length;
  }
  return Object.values(store.byProperty).reduce((sum, list) => sum + list.length, 0);
}

let activeTtvcSyncPromise: Promise<TtvcSyncResult> | null = null;

/**
 * Ack-based replay for locally queued TTVC import jobs:
 * - Replays each queued `PendingTtvcImportJob` individually using its stable `job_id`.
 * - ONLY jobs that receive a `2xx` server acknowledgement are removed from the pending store,
 *   fingerprinted, and written to Confirmed Ledger History.
 * - Jobs that fail (HTTP 4xx/5xx or network error) remain queued intact.
 */
export async function syncPendingTtvcImports(
  options: { propertyId?: string; isOnline?: boolean } = {},
): Promise<TtvcSyncResult> {
  const isOnline =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) {
    return { attempted: 0, synced: 0, failed: 0, errors: [] };
  }

  if (activeTtvcSyncPromise) {
    return activeTtvcSyncPromise;
  }

  const runSync = async (): Promise<TtvcSyncResult> => {
    const initialStore = readPendingTtvcImportsStore();
    const targetProperties = options.propertyId
      ? [options.propertyId]
      : Object.keys(initialStore.byProperty);

    const pendingJobs: PendingTtvcImportJob[] = [];
    for (const propId of targetProperties) {
      const list = initialStore.byProperty[propId] ?? [];
      pendingJobs.push(
        ...[...list].sort((a, b) => a.queued_at.localeCompare(b.queued_at)),
      );
    }

    if (pendingJobs.length === 0) {
      return { attempted: 0, synced: 0, failed: 0, errors: [] };
    }

    let synced = 0;
    let failed = 0;
    const errors: TtvcSyncErrorItem[] = [];

    for (const job of pendingJobs) {
      try {
        const outcome = await importTtvcRows({
          request: job.request,
          isOnline: true,
          pendingJobId: job.job_id,
        });
        if (outcome.sync_status === 'synced') {
          synced += 1;
        } else {
          failed += 1;
          errors.push({
            jobId: job.job_id,
            propertyId: job.property_id,
            fileName: job.request.file_name,
            message: 'Server unreachable; import batch remains queued.',
          });
        }
      } catch (err: unknown) {
        failed += 1;
        errors.push({
          jobId: job.job_id,
          propertyId: job.property_id,
          fileName: job.request.file_name,
          status: err instanceof LpgTtvcHttpError ? err.status : undefined,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to sync pending TTVC import batch.',
        });
      }
    }

    return {
      attempted: pendingJobs.length,
      synced,
      failed,
      errors,
    };
  };

  activeTtvcSyncPromise = runSync().finally(() => {
    activeTtvcSyncPromise = null;
  });

  return activeTtvcSyncPromise;
}
