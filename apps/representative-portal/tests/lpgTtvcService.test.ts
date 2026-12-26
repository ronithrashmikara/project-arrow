import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  createLpgEntry,
  DEMO_LPG_ENTRIES,
  fetchLpgEntries,
  importTtvcRows,
  LPG_STORAGE_KEY,
  LpgTtvcHttpError,
  LpgTtvcStorageError,
  readImportedFingerprintsStore,
  readLpgStore,
  readPendingTtvcImportsStore,
  validateTtvcRows,
} from '../src/services/lpgTtvcService';
import { clearLedgerEntries, getLedgerEntries } from '../src/services/ledgerStore';
import { LpgEntry, LpgEntryCreateInput, TtvcImportRequest } from '../src/types/lpgTtvc';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwOnSet: Error | null = null;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) {
      throw this.throwOnSet;
    }
    this.map.set(key, value);
  }
}

const memoryStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  value: memoryStorage,
  configurable: true,
  writable: true,
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeLpgInput(propertyId: string): LpgEntryCreateInput {
  return {
    property_id: propertyId,
    period: '2026-10-01',
    cylinder_size_kg: 37.5,
    cylinder_count: 4,
    supplier: 'Litro Gas',
    cost_lkr: 50000,
    recorded_by: 'Hotel Rep',
  };
}

function makeTtvcImportRequest(propertyId: string): TtvcImportRequest {
  return {
    property_id: propertyId,
    file_name: 'ttvc_oct.csv',
    file_hash: 'f'.repeat(64),
    imported_by: 'Sustainability Manager',
    headers: ['Period', 'Category', 'Quantity', 'Unit'],
    is_matrix_format: false,
    skip_invalid: true,
    rows: [
      {
        row_number: 2,
        period: '2026-10',
        category: 'Utilities · Electricity',
        quantity: 1854,
        unit: 'kWh',
        raw_details: { Period: '2026-10', Category: 'Utilities · Electricity', Quantity: '1854', Unit: 'kWh' },
      },
    ],
  };
}

describe('lpgTtvcService — HTTP errors, ack-based sync, per-property cache, quota & demo separation', () => {
  beforeEach(() => {
    memoryStorage.throwOnSet = null;
    memoryStorage.clear();
    clearLedgerEntries();
  });

  // -------------------------------------------------------------------------
  // Blocker 1: Explicit HTTP error handling (403, 422, 500) & timeout/retry
  // -------------------------------------------------------------------------

  it('rejects HTTP 403, 422, and 500 on createLpgEntry without local fallback or ledger writes', async () => {
    for (const statusCode of [403, 422, 500]) {
      globalThis.fetch = (async () =>
        jsonResponse(statusCode, { detail: `Server rejected with HTTP ${statusCode}` })) as typeof fetch;

      await assert.rejects(
        () => createLpgEntry({ input: makeLpgInput('prop-hotel-b'), isOnline: true }),
        (err: unknown) => err instanceof LpgTtvcHttpError && err.status === statusCode,
      );

      assert.deepEqual(readLpgStore().byProperty, {});
      assert.equal(getLedgerEntries().length, 0);
    }
  });

  it('rejects HTTP 403, 422, and 500 on importTtvcRows without recording fingerprints or ledger rows', async () => {
    for (const statusCode of [403, 422, 500]) {
      globalThis.fetch = (async () =>
        jsonResponse(statusCode, { detail: `TTVC rejected (${statusCode})` })) as typeof fetch;

      await assert.rejects(
        () => importTtvcRows({ request: makeTtvcImportRequest('prop-hotel-a'), isOnline: true }),
        (err: unknown) => err instanceof LpgTtvcHttpError && err.status === statusCode,
      );

      assert.deepEqual(readImportedFingerprintsStore().byProperty, {});
      assert.deepEqual(readPendingTtvcImportsStore().byProperty, {});
      assert.equal(getLedgerEntries().length, 0);
    }
  });

  it('rejects HTTP 403 on validateTtvcRows explicitly instead of falling back locally', async () => {
    globalThis.fetch = (async () =>
      jsonResponse(403, { detail: 'Access denied for property prop-hotel-b.' })) as typeof fetch;

    await assert.rejects(
      () => validateTtvcRows(makeTtvcImportRequest('prop-hotel-b'), true),
      (err: unknown) => err instanceof LpgTtvcHttpError && err.status === 403,
    );
  });

  it('handles timeout/AbortError as pending without blocking retry, then confirms exactly once after server ack', async () => {
    const req = makeTtvcImportRequest('prop-hotel-a');

    // Attempt 1: timeout (AbortError) while browser appears online -> queued as pending ONLY
    globalThis.fetch = (async () => {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }) as typeof fetch;

    const pendingOutcome = await importTtvcRows({ request: req, isOnline: true });
    assert.equal(pendingOutcome.status, 'pending');
    assert.equal(pendingOutcome.sync_status, 'pending');
    // Must NOT prematurely record fingerprints or falsely confirm to Confirmed Ledger!
    assert.deepEqual(readImportedFingerprintsStore().byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
    assert.equal(readPendingTtvcImportsStore().byProperty['prop-hotel-a']?.length, 1);

    // Attempt 2: server recovers and acknowledges 201 Created -> confirms exactly once
    globalThis.fetch = (async () =>
      jsonResponse(201, {
        import_job_id: 'srv-job-999',
        property_id: 'prop-hotel-a',
        file_name: req.file_name,
        file_hash: req.file_hash,
        status: 'completed',
        rows_imported: 1,
        rows_skipped: 0,
        imported_rows: [
          {
            row_number: 2,
            is_valid: true,
            period: '2026-10',
            property: null,
            category: 'Utilities · Electricity',
            quantity: 1854,
            unit: 'kWh',
            cost_lkr: null,
            scope: 'Scope 2',
            display_value: '1,854 kWh',
            errors: [],
            raw_details: {},
          },
        ],
        skipped_rows: [],
        error_summary: [],
        imported_by: req.imported_by,
        completed_at: '2026-10-31T12:00:00.000Z',
      })) as typeof fetch;

    const syncedOutcome = await importTtvcRows({ request: req, isOnline: true });
    assert.equal(syncedOutcome.status, 'completed');
    assert.equal(syncedOutcome.sync_status, 'synced');
    // Fingerprints recorded ONLY after server ack, pending cleared, ledger written once!
    assert.equal(readImportedFingerprintsStore().byProperty['prop-hotel-a']?.length, 1);
    assert.equal(readPendingTtvcImportsStore().byProperty['prop-hotel-a']?.length, 0);
    const ledger = getLedgerEntries();
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].syncStatus, 'synced');
  });

  // -------------------------------------------------------------------------
  // Blocker 2: Per-property cache, pending reconciliation, quota & empty API
  // -------------------------------------------------------------------------

  it('reconciles offline/transport pending LPG entry on reconnect while preserving other properties', async () => {
    // 1. Transport error while browser reports online -> MUST be marked `pending`, NOT `synced`!
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const pendingA = await createLpgEntry({ input: makeLpgInput('prop-hotel-a'), isOnline: true });
    assert.equal(pendingA.sync_status, 'pending');

    // 2. Offline entry on Property B
    const pendingB = await createLpgEntry({ input: makeLpgInput('prop-hotel-b'), isOnline: false });
    assert.equal(pendingB.sync_status, 'pending');

    // 3. Reconnect: fetch non-empty remote list for Property A -> merges with pendingA, preserves Property B
    const remoteA: LpgEntry = {
      id: 'srv-lpg-a1',
      property_id: 'prop-hotel-a',
      period: '2026-10-01',
      cylinder_size_kg: 12.5,
      cylinder_count: 2,
      total_weight_kg: 25,
      unit: 'kg',
      created_at: '2026-10-15T10:00:00.000Z',
      sync_status: 'synced',
    };
    globalThis.fetch = (async () => jsonResponse(200, [remoteA])) as typeof fetch;

    const resA = await fetchLpgEntries('prop-hotel-a', true);
    assert.equal(resA.fromBackend, true);
    assert.equal(resA.isDemo, false);
    assert.equal(resA.entries.length, 2);
    assert.ok(resA.entries.some((e) => e.id === 'srv-lpg-a1' && e.sync_status === 'synced'));
    assert.ok(resA.entries.some((e) => e.id === pendingA.id && e.sync_status === 'pending'));

    // Property B's entries in localStorage MUST be untouched
    assert.equal(readLpgStore().byProperty['prop-hotel-b']?.length, 1);
    assert.equal(readLpgStore().byProperty['prop-hotel-b']?.[0].id, pendingB.id);

    // 4. Once pendingA's stable ID is returned by the server, it reconciles to synced cleanly
    globalThis.fetch = (async () =>
      jsonResponse(200, [remoteA, { ...pendingA, sync_status: 'synced' }])) as typeof fetch;
    const reconciled = await fetchLpgEntries('prop-hotel-a', true);
    assert.equal(reconciled.entries.length, 2);
    assert.equal(reconciled.entries.find((e) => e.id === pendingA.id)?.sync_status, 'synced');
  });

  it('surfaces localStorage QuotaExceededError explicitly before reporting save success', async () => {
    const quotaErr = new Error('QuotaExceededError');
    quotaErr.name = 'QuotaExceededError';
    memoryStorage.throwOnSet = quotaErr;

    await assert.rejects(
      () => createLpgEntry({ input: makeLpgInput('prop-hotel-a'), isOnline: false }),
      (err: unknown) => err instanceof LpgTtvcStorageError,
    );

    await assert.rejects(
      () => importTtvcRows({ request: makeTtvcImportRequest('prop-hotel-a'), isOnline: false }),
      (err: unknown) => err instanceof LpgTtvcStorageError,
    );

    memoryStorage.throwOnSet = null;
    assert.equal(getLedgerEntries().length, 0);
  });

  it('keeps a successful empty ([]) LPG API response strictly distinct from demo rows', async () => {
    globalThis.fetch = (async () => jsonResponse(200, [])) as typeof fetch;

    const liveEmpty = await fetchLpgEntries('prop-cinnamon-wild-yala', true, {
      allowDemoFallback: true,
    });
    assert.equal(liveEmpty.fromBackend, true);
    assert.equal(liveEmpty.isDemo, false);
    assert.deepEqual(liveEmpty.entries, []);
    assert.deepEqual(readLpgStore().byProperty['prop-cinnamon-wild-yala'], []);

    // Offline + explicit opt-in returns read-only demo rows without writing them to localStorage
    memoryStorage.clear();
    const offlineDemo = await fetchLpgEntries('prop-cinnamon-wild-yala', false, {
      allowDemoFallback: true,
    });
    assert.equal(offlineDemo.fromBackend, false);
    assert.equal(offlineDemo.isDemo, true);
    assert.equal(offlineDemo.entries.length, DEMO_LPG_ENTRIES.length);
    assert.equal(memoryStorage.getItem(LPG_STORAGE_KEY), null);
  });
});
