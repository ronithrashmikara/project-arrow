import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { DocumentType, QueuedBill, DraftExtractionResult } from '../types/ocr';
import { extractBill } from './api';
import { requestBackgroundSync } from './swRegistration';

const DB_NAME = 'project_arrow_r3_db';
const DB_VERSION = 1;
const QUEUE_STORE = 'bill_queue';

export const MAX_SYNC_RETRIES = 3;
export const BASE_BACKOFF_MS = 2_000;
/**
 * Per-item sync lease duration (ms). Exceeds the 120s OCR request timeout so
 * legitimate CPU OCR completes within the lease while crashed/reloaded tabs
 * automatically release ownership after expiration.
 */
export const SYNC_LEASE_DURATION_MS = 135_000;

interface ArrowDB extends DBSchema {
  [QUEUE_STORE]: {
    key: string;
    value: QueuedBill;
    indexes: { 'by-status': string; 'by-created': string };
  };
}

export interface SyncBatchResult {
  synced: number;
  failed: number;
  skipped: number;
}

export interface SyncQueueOptions {
  /** When true (manual "Sync Now"), retries failed items even if they previously hit maxRetries or backoff. */
  forceRetryExhausted?: boolean;
}

export interface LeaseClaimParams {
  leaseOwner: string;
  leaseToken: string;
  nowMs: number;
  leaseDurationMs: number;
  forceRetryExhausted?: boolean;
  isManualRetry?: boolean;
}

export interface QueueStorageAdapter {
  get(id: string): Promise<QueuedBill | undefined>;
  getAll(): Promise<QueuedBill[]>;
  put(item: QueuedBill): Promise<void>;
  delete(id: string): Promise<void>;
  /**
   * Atomically inspect and claim a per-item sync lease.
   * Returns the claimed `syncing` record if acquired, or `null` if the item is
   * already synced, holds an unexpired live lease, or is not currently eligible.
   */
  claimLease(id: string, params: LeaseClaimParams): Promise<QueuedBill | null>;
  /**
   * Atomically update a leased item ONLY if its stored `leaseToken` still matches
   * the caller's claiming token (fences off stale tabs after lease expiration).
   */
  completeLease(
    id: string,
    leaseToken: string,
    updater: (current: QueuedBill) => QueuedBill,
  ): Promise<QueuedBill | null>;
}

export type ExtractBillExecutor = (
  file: Blob | File,
  documentType: DocumentType,
  fileName: string,
  options?: { idempotencyKey?: string },
) => Promise<DraftExtractionResult>;

export interface OfflineQueueEngineDeps {
  storage?: QueueStorageAdapter;
  extractBillFn?: ExtractBillExecutor;
  requestBgSyncFn?: () => Promise<boolean>;
  nowFn?: () => number;
  leaseOwner?: string;
  leaseDurationMs?: number;
  baseBackoffMs?: number;
}

function generateStableToken(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

function createSafeObjectUrl(blob: Blob): string | undefined {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      return URL.createObjectURL(blob);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function revokeSafeObjectUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore cleanup errors
    }
  }
}

/** True ONLY when an item is in `syncing` status with a valid, unexpired lease. */
export function hasActiveLease(bill: QueuedBill, nowMs: number = Date.now()): boolean {
  if (bill.status !== 'syncing') return false;
  if (!bill.leaseToken || !bill.leaseExpiresAt) return false;
  const expiresMs = Date.parse(bill.leaseExpiresAt);
  return Number.isFinite(expiresMs) && expiresMs > nowMs;
}

/** True when an item is stuck in `syncing` with a missing, invalid, or expired lease. */
export function isLeaseExpired(bill: QueuedBill, nowMs: number = Date.now()): boolean {
  return bill.status === 'syncing' && !hasActiveLease(bill, nowMs);
}

/** Ensure a queued bill always has a deterministic, stable idempotency key. */
export function ensureIdempotencyKey(bill: Pick<QueuedBill, 'id' | 'idempotencyKey'>): string {
  if (bill.idempotencyKey && bill.idempotencyKey.trim()) {
    return bill.idempotencyKey.trim();
  }
  return `idem_${bill.id}`;
}

export function normalizeQueuedBill(
  raw: QueuedBill,
  nowMs: number = Date.now(),
  previewUrlCache?: Map<string, string>,
): QueuedBill {
  const retryCount =
    typeof raw.retryCount === 'number' && Number.isFinite(raw.retryCount) ? raw.retryCount : 0;
  const maxRetries =
    typeof raw.maxRetries === 'number' && raw.maxRetries > 0 ? raw.maxRetries : MAX_SYNC_RETRIES;
  const lastError = raw.lastError ?? raw.error;
  const idempotencyKey = ensureIdempotencyKey(raw);

  let previewUrl = previewUrlCache?.get(raw.id);
  if (!previewUrl && typeof Blob !== 'undefined' && raw.blob instanceof Blob) {
    previewUrl = createSafeObjectUrl(raw.blob);
    if (previewUrl && previewUrlCache) {
      previewUrlCache.set(raw.id, previewUrl);
    }
  }

  // Recover items left in `syncing` after a tab crash/reload once their lease expires (or if missing)
  const expiredSyncing = isLeaseExpired(raw, nowMs);
  const normalizedStatus =
    raw.status === 'pending' || expiredSyncing ? 'queued' : raw.status;

  return {
    ...raw,
    idempotencyKey,
    status: normalizedStatus,
    retryCount,
    maxRetries,
    lastError,
    error: lastError,
    leaseOwner: expiredSyncing ? undefined : raw.leaseOwner,
    leaseToken: expiredSyncing ? undefined : raw.leaseToken,
    leaseExpiresAt: expiredSyncing ? undefined : raw.leaseExpiresAt,
    previewUrl: previewUrl ?? raw.previewUrl,
  };
}

export function computeNextRetryIso(
  retryCount: number,
  nowMs: number = Date.now(),
  baseBackoffMs: number = BASE_BACKOFF_MS,
): string {
  // Exponential backoff: 2s, 6s, 18s (bounded)
  const delayMs = baseBackoffMs * Math.pow(3, Math.max(0, retryCount - 1));
  return new Date(nowMs + delayMs).toISOString();
}

export function isPendingOrFailed(bill: QueuedBill, nowMs: number = Date.now()): boolean {
  return (
    bill.status === 'queued' ||
    bill.status === 'pending' ||
    bill.status === 'failed' ||
    isLeaseExpired(bill, nowMs)
  );
}

export function hasExhaustedRetries(bill: QueuedBill): boolean {
  const max = bill.maxRetries ?? MAX_SYNC_RETRIES;
  return bill.status === 'failed' && (bill.retryCount ?? 0) >= max;
}

export function isEligibleForAutoSync(bill: QueuedBill, nowMs: number = Date.now()): boolean {
  if (bill.status === 'synced') return false;
  if (bill.status === 'syncing') {
    return isLeaseExpired(bill, nowMs);
  }
  if (bill.status === 'queued' || bill.status === 'pending') return true;
  if (bill.status !== 'failed') return false;
  if (hasExhaustedRetries(bill)) return false;
  if (bill.nextRetryAt) {
    const retryAt = Date.parse(bill.nextRetryAt);
    if (Number.isFinite(retryAt) && retryAt > nowMs) return false;
  }
  return true;
}

/**
 * Compute delay in ms until the next automatic sync should run:
 * - `0` if any item is immediately eligible (queued, retry-due, or expired-lease recovery).
 * - `> 0` for the earliest future `nextRetryAt` (or live `leaseExpiresAt`) across pending items.
 * - `null` if no automatic retry or lease check is needed.
 */
export function getNextAutoRetryDelayMs(
  queue: QueuedBill[],
  nowMs: number = Date.now(),
): number | null {
  let earliestFutureMs: number | null = null;

  for (const bill of queue) {
    if (bill.status === 'synced') continue;

    if (isEligibleForAutoSync(bill, nowMs)) {
      return 0;
    }

    if (bill.status === 'failed' && !hasExhaustedRetries(bill) && bill.nextRetryAt) {
      const retryAtMs = Date.parse(bill.nextRetryAt);
      if (Number.isFinite(retryAtMs) && retryAtMs > nowMs) {
        earliestFutureMs =
          earliestFutureMs === null ? retryAtMs : Math.min(earliestFutureMs, retryAtMs);
      }
    } else if (hasActiveLease(bill, nowMs) && bill.leaseExpiresAt) {
      const expiresMs = Date.parse(bill.leaseExpiresAt);
      if (Number.isFinite(expiresMs) && expiresMs > nowMs) {
        // Wake shortly after lease expiry to recover if the owning tab crashed
        const recoveryMs = expiresMs + 50;
        earliestFutureMs =
          earliestFutureMs === null ? recoveryMs : Math.min(earliestFutureMs, recoveryMs);
      }
    }
  }

  return earliestFutureMs === null ? null : Math.max(0, earliestFutureMs - nowMs);
}

/** Evaluate atomic lease claim rules shared by IndexedDB and in-memory adapters. */
export function evaluateLeaseClaim(
  current: QueuedBill | undefined,
  params: LeaseClaimParams,
): QueuedBill | null {
  if (!current || current.status === 'synced') {
    return null;
  }

  // Never double-claim a genuinely live, unexpired lease owned by another tab/attempt
  if (hasActiveLease(current, params.nowMs)) {
    return null;
  }

  const normalized = normalizeQueuedBill(current, params.nowMs);
  const maxRetries = normalized.maxRetries ?? MAX_SYNC_RETRIES;

  if (!params.isManualRetry && !params.forceRetryExhausted) {
    if (!isEligibleForAutoSync(normalized, params.nowMs)) {
      return null;
    }
  }

  const resetRetriesForManual =
    (params.isManualRetry || params.forceRetryExhausted) && hasExhaustedRetries(normalized);

  const nextRetryCount = resetRetriesForManual
    ? Math.max(0, maxRetries - 1)
    : normalized.retryCount;

  return {
    ...normalized,
    idempotencyKey: ensureIdempotencyKey(normalized),
    status: 'syncing',
    retryCount: nextRetryCount,
    maxRetries,
    nextRetryAt:
      params.isManualRetry || params.forceRetryExhausted ? undefined : normalized.nextRetryAt,
    lastAttemptAt: new Date(params.nowMs).toISOString(),
    leaseOwner: params.leaseOwner,
    leaseToken: params.leaseToken,
    leaseExpiresAt: new Date(params.nowMs + params.leaseDurationMs).toISOString(),
  };
}

/** Production IndexedDB storage adapter using single readwrite transactions for atomic lease ops. */
function createIndexedDbStorageAdapter(): QueueStorageAdapter {
  let dbPromise: Promise<IDBPDatabase<ArrowDB>> | null = null;

  const getDB = (): Promise<IDBPDatabase<ArrowDB>> => {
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
  };

  return {
    async get(id: string): Promise<QueuedBill | undefined> {
      const db = await getDB();
      return db.get(QUEUE_STORE, id);
    },
    async getAll(): Promise<QueuedBill[]> {
      const db = await getDB();
      return db.getAll(QUEUE_STORE);
    },
    async put(item: QueuedBill): Promise<void> {
      const db = await getDB();
      await db.put(QUEUE_STORE, item);
    },
    async delete(id: string): Promise<void> {
      const db = await getDB();
      await db.delete(QUEUE_STORE, id);
    },
    async claimLease(id: string, params: LeaseClaimParams): Promise<QueuedBill | null> {
      const db = await getDB();
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      const current = await tx.store.get(id);
      const claimed = evaluateLeaseClaim(current, params);
      if (!claimed) {
        await tx.done;
        return null;
      }
      await tx.store.put(claimed);
      await tx.done;
      return claimed;
    },
    async completeLease(
      id: string,
      leaseToken: string,
      updater: (current: QueuedBill) => QueuedBill,
    ): Promise<QueuedBill | null> {
      const db = await getDB();
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      const current = await tx.store.get(id);
      if (!current || current.leaseToken !== leaseToken) {
        await tx.done;
        return null;
      }
      const next = updater(current);
      await tx.store.put(next);
      await tx.done;
      return next;
    },
  };
}

/**
 * Create an isolated offline queue engine instance (supports dependency injection for
 * multi-tab lease tests, crash recovery tests, and deterministic backoff scheduling).
 */
export function createOfflineQueueEngine(deps: OfflineQueueEngineDeps = {}) {
  const storage = deps.storage ?? createIndexedDbStorageAdapter();
  const extractBillFn = deps.extractBillFn ?? extractBill;
  const requestBgSyncFn = deps.requestBgSyncFn ?? (() => requestBackgroundSync());
  const nowFn = deps.nowFn ?? (() => Date.now());
  const leaseOwner = deps.leaseOwner ?? generateStableToken('tab');
  const leaseDurationMs = deps.leaseDurationMs ?? SYNC_LEASE_DURATION_MS;
  const baseBackoffMs = deps.baseBackoffMs ?? BASE_BACKOFF_MS;

  const previewUrlCache = new Map<string, string>();
  let activeSyncPromise: Promise<SyncBatchResult> | null = null;

  type QueueListener = (queue: QueuedBill[]) => void;
  const listeners: Set<QueueListener> = new Set();

  async function getQueuedBills(): Promise<QueuedBill[]> {
    const nowMs = nowFn();
    const all = await storage.getAll();
    return all
      .map((raw) => normalizeQueuedBill(raw, nowMs, previewUrlCache))
      .sort((a, b) => new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime());
  }

  function notifyListeners() {
    void getQueuedBills().then((items) => {
      listeners.forEach((cb) => cb(items));
    });
  }

  function subscribeToQueue(callback: QueueListener): () => void {
    listeners.add(callback);
    void getQueuedBills().then(callback);
    return () => {
      listeners.delete(callback);
    };
  }

  async function enqueueBill(
    blob: Blob,
    fileName: string,
    documentType: DocumentType,
  ): Promise<QueuedBill> {
    const nowMs = nowFn();
    const id = generateStableToken('bill');
    const idempotencyKey = generateStableToken('idem');
    const previewUrl = createSafeObjectUrl(blob);
    if (previewUrl) {
      previewUrlCache.set(id, previewUrl);
    }

    const item: QueuedBill = {
      id,
      idempotencyKey,
      blob,
      previewUrl,
      fileName,
      fileSize: blob.size,
      documentType,
      capturedAt: new Date(nowMs).toISOString(),
      status: 'queued',
      retryCount: 0,
      maxRetries: MAX_SYNC_RETRIES,
    };

    await storage.put(item);
    notifyListeners();

    void requestBgSyncFn();
    return item;
  }

  async function removeQueuedBill(id: string): Promise<void> {
    await storage.delete(id);
    const cachedUrl = previewUrlCache.get(id);
    if (cachedUrl) {
      revokeSafeObjectUrl(cachedUrl);
      previewUrlCache.delete(id);
    }
    notifyListeners();
  }

  async function clearSyncedBills(): Promise<number> {
    const all = await storage.getAll();
    let removed = 0;
    for (const item of all) {
      if (item.status === 'synced') {
        await storage.delete(item.id);
        const cachedUrl = previewUrlCache.get(item.id);
        if (cachedUrl) {
          revokeSafeObjectUrl(cachedUrl);
          previewUrlCache.delete(item.id);
        }
        removed += 1;
      }
    }
    if (removed > 0) notifyListeners();
    return removed;
  }

  async function updateQueuedBill(item: QueuedBill): Promise<void> {
    await storage.put(item);
    notifyListeners();
  }

  async function processWithLease(
    id: string,
    claimParams: { forceRetryExhausted?: boolean; isManualRetry?: boolean },
    onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
  ): Promise<'synced' | 'failed' | 'skipped'> {
    const leaseToken = generateStableToken('lease');
    const claimed = await storage.claimLease(id, {
      leaseOwner,
      leaseToken,
      nowMs: nowFn(),
      leaseDurationMs,
      forceRetryExhausted: claimParams.forceRetryExhausted,
      isManualRetry: claimParams.isManualRetry,
    });

    if (!claimed) {
      return 'skipped';
    }

    notifyListeners();

    const maxRetries = claimed.maxRetries ?? MAX_SYNC_RETRIES;
    const stableKey = ensureIdempotencyKey(claimed);

    try {
      const draft = await extractBillFn(
        claimed.blob,
        claimed.documentType,
        claimed.fileName,
        { idempotencyKey: stableKey },
      );

      const finalized = await storage.completeLease(id, leaseToken, (current) => ({
        ...current,
        idempotencyKey: stableKey,
        status: 'synced',
        extractedDraft: draft,
        lastError: undefined,
        error: undefined,
        nextRetryAt: undefined,
        leaseOwner: undefined,
        leaseToken: undefined,
        leaseExpiresAt: undefined,
      }));

      if (!finalized) {
        // Stale tab whose lease expired before completion — do not invoke duplicate callbacks
        return 'skipped';
      }

      const hydrated = normalizeQueuedBill(finalized, nowFn(), previewUrlCache);
      notifyListeners();
      onBillSuccess?.(hydrated, draft);
      return 'synced';
    } catch (err: unknown) {
      const failureNowMs = nowFn();
      const message = err instanceof Error ? err.message : 'Network sync failed';

      const finalizedFailure = await storage.completeLease(id, leaseToken, (current) => {
        const nextRetryCount = (current.retryCount ?? 0) + 1;
        const exhausted = nextRetryCount >= maxRetries;
        return {
          ...current,
          idempotencyKey: stableKey,
          status: 'failed',
          retryCount: nextRetryCount,
          maxRetries,
          lastAttemptAt: new Date(failureNowMs).toISOString(),
          lastError: message,
          error: message,
          nextRetryAt: exhausted
            ? undefined
            : computeNextRetryIso(nextRetryCount, failureNowMs, baseBackoffMs),
          leaseOwner: undefined,
          leaseToken: undefined,
          leaseExpiresAt: undefined,
        };
      });

      if (!finalizedFailure) {
        return 'skipped';
      }

      notifyListeners();
      return 'failed';
    }
  }

  async function retryQueuedBill(
    id: string,
    onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
  ): Promise<boolean> {
    const outcome = await processWithLease(id, { isManualRetry: true }, onBillSuccess);
    return outcome === 'synced';
  }

  async function syncQueue(
    onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
    options: SyncQueueOptions = {},
  ): Promise<SyncBatchResult> {
    if (activeSyncPromise) {
      return activeSyncPromise;
    }

    activeSyncPromise = (async () => {
      const nowMs = nowFn();
      const rawAll = await storage.getAll();
      const candidates = rawAll
        .filter((b) => isPendingOrFailed(b, nowMs))
        .sort((a, b) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime());

      let synced = 0;
      let failed = 0;
      let skipped = 0;

      for (const candidate of candidates) {
        const outcome = await processWithLease(
          candidate.id,
          { forceRetryExhausted: options.forceRetryExhausted },
          onBillSuccess,
        );
        if (outcome === 'synced') synced += 1;
        else if (outcome === 'failed') failed += 1;
        else skipped += 1;
      }

      if (failed > 0) {
        void requestBgSyncFn();
      }

      return { synced, failed, skipped };
    })();

    try {
      return await activeSyncPromise;
    } finally {
      activeSyncPromise = null;
    }
  }

  return {
    leaseOwner,
    enqueueBill,
    getQueuedBills,
    removeQueuedBill,
    clearSyncedBills,
    updateQueuedBill,
    retryQueuedBill,
    syncQueue,
    subscribeToQueue,
  };
}

/**
 * Timer-based retry & startup recovery scheduler:
 * - Immediately fires when online and pending/retry-due/expired-lease items exist (startup recovery).
 * - Schedules a future `setTimeout` for the earliest `nextRetryAt` (or lease expiry) so retries
 *   automatically run without needing another `online` event.
 */
export function createQueueRetryScheduler(params: {
  onTriggerSync: () => void;
  nowFn?: () => number;
  setTimer?: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}) {
  const nowFn = params.nowFn ?? (() => Date.now());
  const setTimer = params.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = params.clearTimer ?? ((handle) => clearTimeout(handle));

  let activeTimer: ReturnType<typeof setTimeout> | null = null;

  function cancel(): void {
    if (activeTimer !== null) {
      clearTimer(activeTimer);
      activeTimer = null;
    }
  }

  function evaluate(queue: QueuedBill[], isOnline: boolean, isSyncing: boolean): number | null {
    cancel();
    if (!isOnline || isSyncing) {
      return null;
    }

    const delayMs = getNextAutoRetryDelayMs(queue, nowFn());
    if (delayMs === null) {
      return null;
    }

    if (delayMs === 0) {
      params.onTriggerSync();
      return 0;
    }

    activeTimer = setTimer(() => {
      activeTimer = null;
      params.onTriggerSync();
    }, delayMs);

    return delayMs;
  }

  return {
    evaluate,
    cancel,
  };
}

// Default application singleton preserving all existing exports
const defaultEngine = createOfflineQueueEngine();

export const subscribeToQueue = defaultEngine.subscribeToQueue;
export const enqueueBill = defaultEngine.enqueueBill;
export const getQueuedBills = defaultEngine.getQueuedBills;
export const removeQueuedBill = defaultEngine.removeQueuedBill;
export const clearSyncedBills = defaultEngine.clearSyncedBills;
export const updateQueuedBill = defaultEngine.updateQueuedBill;
export const retryQueuedBill = defaultEngine.retryQueuedBill;
export const syncQueue = defaultEngine.syncQueue;
