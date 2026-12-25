import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { DocumentType, QueuedBill, DraftExtractionResult } from '../types/ocr';
import { extractBill } from './api';
import { requestBackgroundSync } from './swRegistration';

const DB_NAME = 'project_arrow_r3_db';
const DB_VERSION = 1;
const QUEUE_STORE = 'bill_queue';

export const MAX_SYNC_RETRIES = 3;
const BASE_BACKOFF_MS = 2_000;

interface ArrowDB extends DBSchema {
  [QUEUE_STORE]: {
    key: string;
    value: QueuedBill;
    indexes: { 'by-status': string; 'by-created': string };
  };
}

let dbPromise: Promise<IDBPDatabase<ArrowDB>> | null = null;
let activeSyncPromise: Promise<SyncBatchResult> | null = null;

/** Cache live object URLs per bill ID so thumbnails stay valid across page reloads without leaking. */
const previewUrlCache = new Map<string, string>();

export interface SyncBatchResult {
  synced: number;
  failed: number;
  skipped: number;
}

export interface SyncQueueOptions {
  /** When true (manual "Sync Now"), retries failed items even if they previously hit maxRetries or backoff. */
  forceRetryExhausted?: boolean;
}

function getDB(): Promise<IDBPDatabase<ArrowDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ArrowDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(QUEUE_STORE)) {
          const store = db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
          store.createIndex('by-status', 'status');
          store.createIndex('by-created', 'capturedAt');
        }
      },
    });
  }
  return dbPromise;
}

function normalizeRecord(raw: QueuedBill): QueuedBill {
  const retryCount = typeof raw.retryCount === 'number' && Number.isFinite(raw.retryCount) ? raw.retryCount : 0;
  const maxRetries = typeof raw.maxRetries === 'number' && raw.maxRetries > 0 ? raw.maxRetries : MAX_SYNC_RETRIES;
  const lastError = raw.lastError ?? raw.error;

  let previewUrl = previewUrlCache.get(raw.id);
  if (!previewUrl && raw.blob instanceof Blob) {
    previewUrl = URL.createObjectURL(raw.blob);
    previewUrlCache.set(raw.id, previewUrl);
  }

  return {
    ...raw,
    status: raw.status === 'pending' ? 'queued' : raw.status,
    retryCount,
    maxRetries,
    lastError,
    error: lastError,
    previewUrl: previewUrl ?? raw.previewUrl,
  };
}

function computeNextRetryIso(retryCount: number): string {
  // Exponential backoff: 2s, 6s, 18s (bounded)
  const delayMs = BASE_BACKOFF_MS * Math.pow(3, Math.max(0, retryCount - 1));
  return new Date(Date.now() + delayMs).toISOString();
}

export function isPendingOrFailed(bill: QueuedBill): boolean {
  return bill.status === 'queued' || bill.status === 'pending' || bill.status === 'failed';
}

export function hasExhaustedRetries(bill: QueuedBill): boolean {
  const max = bill.maxRetries ?? MAX_SYNC_RETRIES;
  return bill.status === 'failed' && (bill.retryCount ?? 0) >= max;
}

export function isEligibleForAutoSync(bill: QueuedBill, nowMs: number = Date.now()): boolean {
  if (bill.status === 'queued' || bill.status === 'pending') return true;
  if (bill.status !== 'failed') return false;
  if (hasExhaustedRetries(bill)) return false;
  if (bill.nextRetryAt) {
    const retryAt = Date.parse(bill.nextRetryAt);
    if (Number.isFinite(retryAt) && retryAt > nowMs) return false;
  }
  return true;
}

type QueueListener = (queue: QueuedBill[]) => void;
const listeners: Set<QueueListener> = new Set();

export function subscribeToQueue(callback: QueueListener): () => void {
  listeners.add(callback);
  getQueuedBills().then(callback);
  return () => {
    listeners.delete(callback);
  };
}

function notifyListeners() {
  getQueuedBills().then((items) => {
    listeners.forEach((cb) => cb(items));
  });
}

/** Store a captured bill image in IndexedDB and request Background Sync if supported. */
export async function enqueueBill(
  blob: Blob,
  fileName: string,
  documentType: DocumentType,
): Promise<QueuedBill> {
  const db = await getDB();
  const id = `bill_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const previewUrl = URL.createObjectURL(blob);
  previewUrlCache.set(id, previewUrl);

  const item: QueuedBill = {
    id,
    blob,
    previewUrl,
    fileName,
    fileSize: blob.size,
    documentType,
    capturedAt: new Date().toISOString(),
    status: 'queued',
    retryCount: 0,
    maxRetries: MAX_SYNC_RETRIES,
  };

  await db.put(QUEUE_STORE, item);
  notifyListeners();

  // Register a Service Worker background sync tag (safely no-ops when unsupported)
  void requestBackgroundSync();

  return item;
}

/** Retrieve all queued bills from IndexedDB (newest first, hydrated with valid preview URLs). */
export async function getQueuedBills(): Promise<QueuedBill[]> {
  const db = await getDB();
  const all = await db.getAll(QUEUE_STORE);
  return all
    .map(normalizeRecord)
    .sort((a, b) => new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime());
}

/** Delete a bill from the queue. */
export async function removeQueuedBill(id: string): Promise<void> {
  const db = await getDB();
  await db.delete(QUEUE_STORE, id);
  const cachedUrl = previewUrlCache.get(id);
  if (cachedUrl) {
    URL.revokeObjectURL(cachedUrl);
    previewUrlCache.delete(id);
  }
  notifyListeners();
}

/** Remove all already-synced bills from IndexedDB. */
export async function clearSyncedBills(): Promise<number> {
  const db = await getDB();
  const all = await db.getAll(QUEUE_STORE);
  let removed = 0;
  for (const item of all) {
    if (item.status === 'synced') {
      await db.delete(QUEUE_STORE, item.id);
      const cachedUrl = previewUrlCache.get(item.id);
      if (cachedUrl) {
        URL.revokeObjectURL(cachedUrl);
        previewUrlCache.delete(item.id);
      }
      removed += 1;
    }
  }
  if (removed > 0) notifyListeners();
  return removed;
}

/** Update an existing queued bill record. */
export async function updateQueuedBill(item: QueuedBill): Promise<void> {
  const db = await getDB();
  await db.put(QUEUE_STORE, item);
  notifyListeners();
}

async function processSingleBill(
  db: IDBPDatabase<ArrowDB>,
  rawBill: QueuedBill,
  onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
): Promise<boolean> {
  const bill = normalizeRecord(rawBill);
  const maxRetries = bill.maxRetries ?? MAX_SYNC_RETRIES;

  try {
    const syncingRecord: QueuedBill = {
      ...bill,
      status: 'syncing',
      lastAttemptAt: new Date().toISOString(),
    };
    await db.put(QUEUE_STORE, syncingRecord);
    notifyListeners();

    const draft = await extractBill(bill.blob, bill.documentType, bill.fileName);

    const syncedRecord: QueuedBill = {
      ...syncingRecord,
      status: 'synced',
      extractedDraft: draft,
      lastError: undefined,
      error: undefined,
      nextRetryAt: undefined,
    };
    await db.put(QUEUE_STORE, syncedRecord);
    notifyListeners();

    onBillSuccess?.(syncedRecord, draft);
    return true;
  } catch (err: unknown) {
    const nextRetryCount = (bill.retryCount ?? 0) + 1;
    const message = err instanceof Error ? err.message : 'Network sync failed';
    const exhausted = nextRetryCount >= maxRetries;

    const failedRecord: QueuedBill = {
      ...bill,
      status: 'failed',
      retryCount: nextRetryCount,
      maxRetries,
      lastAttemptAt: new Date().toISOString(),
      lastError: message,
      error: message,
      nextRetryAt: exhausted ? undefined : computeNextRetryIso(nextRetryCount),
    };
    await db.put(QUEUE_STORE, failedRecord);
    notifyListeners();
    return false;
  }
}

/** Manually retry a single queued or failed bill immediately. */
export async function retryQueuedBill(
  id: string,
  onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
): Promise<boolean> {
  const db = await getDB();
  const existing = await db.get(QUEUE_STORE, id);
  if (!existing || existing.status === 'syncing' || existing.status === 'synced') {
    return false;
  }

  const normalized = normalizeRecord(existing);
  const resetForManual: QueuedBill = {
    ...normalized,
    // Allow a manual retry even if max retries were reached previously
    retryCount:
      normalized.retryCount >= (normalized.maxRetries ?? MAX_SYNC_RETRIES)
        ? (normalized.maxRetries ?? MAX_SYNC_RETRIES) - 1
        : normalized.retryCount,
    nextRetryAt: undefined,
  };

  return processSingleBill(db, resetForManual, onBillSuccess);
}

/** Process and sync eligible queued bills to FastAPI backend with bounded retry. */
export async function syncQueue(
  onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
  options: SyncQueueOptions = {},
): Promise<SyncBatchResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const db = await getDB();
    const all = (await db.getAll(QUEUE_STORE)).map(normalizeRecord);
    const nowMs = Date.now();

    const candidates = all.filter((b) => isPendingOrFailed(b));
    let synced = 0;
    let failed = 0;
    let skipped = 0;

    for (const bill of candidates) {
      if (!options.forceRetryExhausted && !isEligibleForAutoSync(bill, nowMs)) {
        skipped += 1;
        continue;
      }

      const toProcess: QueuedBill =
        options.forceRetryExhausted && hasExhaustedRetries(bill)
          ? {
              ...bill,
              retryCount: Math.max(0, (bill.maxRetries ?? MAX_SYNC_RETRIES) - 1),
              nextRetryAt: undefined,
            }
          : bill;

      const ok = await processSingleBill(db, toProcess, onBillSuccess);
      if (ok) synced += 1;
      else failed += 1;
    }

    // Re-register Background Sync if retryable items remain after a partial/failed pass
    if (failed > 0) {
      void requestBackgroundSync();
    }

    return { synced, failed, skipped };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}
