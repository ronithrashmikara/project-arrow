import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  countPendingLpgEntries,
  countPendingTtvcImports,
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
  syncPendingLpgEntries,
  syncPendingTtvcImports,
  validateTtvcRows,
} from '../src/services/lpgTtvcService';
import {
  addLedgerEntry,
  clearLedgerEntries,
  getLedgerEntries,
  syncOfflineManualEntries,
} from '../src/services/ledgerStore';
import { LpgEntry, LpgEntryCreateInput, TtvcImportRequest } from '../src/types/lpgTtvc';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwOnSet: Error | null = null;
  public throwOnKey: { key: string; error: Error } | null = null;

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
    if (this.throwOnKey && this.throwOnKey.key === key) {
      throw this.throwOnKey.error;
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
    memoryStorage.throwOnKey = null;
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

  // -------------------------------------------------------------------------
  // Follow-up Blocker 2: Ack-Based Dual-Store Sync for LPG
  // -------------------------------------------------------------------------

  it('syncOfflineManualEntries() excludes LPG rows so zero network calls never mark LPG ledger rows synced', async () => {
    const offlineLpg = await createLpgEntry({
      input: makeLpgInput('prop-hotel-a'),
      isOnline: false,
    });
    assert.equal(offlineLpg.sync_status, 'pending');

    // Add an unrelated legacy manual entry queued offline
    addLedgerEntry({
      id: 'manual-legacy-submeter-01',
      source: 'manual_entry',
      category: 'Sub-Meter Electricity',
      scope: 'Scope 2',
      summaryValue: '250 kWh',
      numericValue: 250,
      unit: 'kWh',
      periodOrDate: '2026-10',
      submittedBy: 'Hotel Rep',
      timestamp: '2026-10-20T10:00:00.000Z',
      evidenceHash: 'a'.repeat(64),
      syncStatus: 'queued_offline',
      details: { meter: 'Kitchen' },
    });

    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('Unexpected fetch during syncOfflineManualEntries');
    }) as typeof fetch;

    const promoted = syncOfflineManualEntries();
    assert.equal(promoted, 1);
    assert.equal(fetchCalls, 0);

    const ledger = getLedgerEntries();
    const lpgRow = ledger.find((e) => e.id === `lpg-${offlineLpg.id}`);
    const legacyRow = ledger.find((e) => e.id === 'manual-legacy-submeter-01');

    assert.equal(legacyRow?.syncStatus, 'synced');
    assert.equal(lpgRow?.syncStatus, 'queued_offline');
    assert.equal(readLpgStore().byProperty['prop-hotel-a']?.[0].sync_status, 'pending');
    assert.equal(countPendingLpgEntries('prop-hotel-a'), 1);
  });

  it('failed LPG replay (offline, network error, 401, 403, 422, 500) leaves both stores un-promoted with zero duplicates', async () => {
    const pending = await createLpgEntry({
      input: makeLpgInput('prop-hotel-a'),
      isOnline: false,
    });

    // Offline replay -> 0 network calls, 0 promotions
    let offlineCalls = 0;
    globalThis.fetch = (async () => {
      offlineCalls += 1;
      return jsonResponse(201, {});
    }) as typeof fetch;
    const offlineRes = await syncPendingLpgEntries({ isOnline: false });
    assert.equal(offlineRes.attempted, 0);
    assert.equal(offlineCalls, 0);

    const failureHandlers: Array<{ label: string; fn: () => Promise<Response> }> = [
      {
        label: 'network TypeError',
        fn: async () => {
          throw new TypeError('Failed to fetch');
        },
      },
      {
        label: 'HTTP 401',
        fn: async () => jsonResponse(401, { detail: 'Authentication required.' }),
      },
      {
        label: 'HTTP 403',
        fn: async () => jsonResponse(403, { detail: 'Access denied.' }),
      },
      {
        label: 'HTTP 422',
        fn: async () => jsonResponse(422, { detail: 'Invalid cylinder count.' }),
      },
      {
        label: 'HTTP 500',
        fn: async () => jsonResponse(500, { detail: 'Database outage.' }),
      },
    ];

    for (const scenario of failureHandlers) {
      globalThis.fetch = scenario.fn as typeof fetch;
      const result = await syncPendingLpgEntries({ propertyId: 'prop-hotel-a', isOnline: true });

      assert.equal(result.attempted, 1, scenario.label);
      assert.equal(result.synced, 0, scenario.label);
      assert.equal(result.failed, 1, scenario.label);
      assert.equal(result.errors.length, 1, scenario.label);

      const lpgRows = readLpgStore().byProperty['prop-hotel-a'] ?? [];
      assert.equal(lpgRows.length, 1, scenario.label);
      assert.equal(lpgRows[0].id, pending.id, scenario.label);
      assert.equal(lpgRows[0].sync_status, 'pending', scenario.label);

      const ledgerRows = getLedgerEntries();
      assert.equal(ledgerRows.length, 1, scenario.label);
      assert.equal(ledgerRows[0].id, `lpg-${pending.id}`, scenario.label);
      assert.equal(ledgerRows[0].syncStatus, 'queued_offline', scenario.label);
    }
  });

  it('successful 2xx LPG replay transitions both stores to synced and is idempotent on retry', async () => {
    const pending = await createLpgEntry({
      input: makeLpgInput('prop-hotel-a'),
      isOnline: false,
    });
    assert.equal(countPendingLpgEntries('prop-hotel-a'), 1);

    let postCalls = 0;
    const serverEntry: LpgEntry = {
      ...pending,
      id: 'srv-lpg-uuid-555',
      created_at: '2026-10-22T09:00:00.000Z',
      sync_status: 'synced',
    };
    delete serverEntry.client_id;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      postCalls += 1;
      assert.equal(init?.method, 'POST');
      return jsonResponse(201, serverEntry);
    }) as typeof fetch;

    const first = await syncPendingLpgEntries({ propertyId: 'prop-hotel-a', isOnline: true });
    assert.equal(first.attempted, 1);
    assert.equal(first.synced, 1);
    assert.equal(first.failed, 0);
    assert.equal(postCalls, 1);

    const lpgRows = readLpgStore().byProperty['prop-hotel-a'] ?? [];
    assert.equal(lpgRows.length, 1);
    assert.equal(lpgRows[0].id, 'srv-lpg-uuid-555');
    assert.equal(lpgRows[0].client_id, pending.id);
    assert.equal(lpgRows[0].sync_status, 'synced');
    assert.equal(countPendingLpgEntries('prop-hotel-a'), 0);

    const ledgerRows = getLedgerEntries();
    assert.equal(ledgerRows.length, 1);
    assert.equal(ledgerRows[0].id, `lpg-${pending.id}`);
    assert.equal(ledgerRows[0].syncStatus, 'synced');
    assert.equal(ledgerRows[0].details.server_entry_id, 'srv-lpg-uuid-555');

    // Second replay -> idempotent (0 network calls, 0 duplicates)
    const second = await syncPendingLpgEntries({ propertyId: 'prop-hotel-a', isOnline: true });
    assert.equal(second.attempted, 0);
    assert.equal(second.synced, 0);
    assert.equal(postCalls, 1);
    assert.equal(readLpgStore().byProperty['prop-hotel-a']?.length, 1);
    assert.equal(getLedgerEntries().length, 1);
  });

  it('rolls back local LPG store and throws LpgTtvcStorageError if Confirmed Ledger persistence fails on quota', async () => {
    const quotaErr = new Error('QuotaExceededError: Ledger full');
    quotaErr.name = 'QuotaExceededError';
    memoryStorage.throwOnKey = {
      key: 'project_arrow_confirmed_ledger_v1',
      error: quotaErr,
    };

    await assert.rejects(
      () => createLpgEntry({ input: makeLpgInput('prop-hotel-a'), isOnline: false }),
      (err: unknown) => err instanceof LpgTtvcStorageError,
    );

    memoryStorage.throwOnKey = null;
    assert.deepEqual(readLpgStore().byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
  });

  // -------------------------------------------------------------------------
  // Follow-up Blocker 3: Clear Pending TTVC Jobs by Stable job_id Only
  // -------------------------------------------------------------------------

  it('clears ONLY the acknowledged job_id when two batches from the same workbook/file/hash are queued (pending count 2 -> 1)', async () => {
    const sharedHash = 'e'.repeat(64);
    const sharedFileName = 'luna_laguna_fy25.xlsx';

    const sheetBatch1: TtvcImportRequest = {
      property_id: 'prop-hotel-a',
      file_name: sharedFileName,
      file_hash: sharedHash,
      imported_by: 'Sustainability Manager',
      headers: ['Period', 'Category', 'Quantity', 'Unit'],
      is_matrix_format: true,
      skip_invalid: true,
      rows: [
        {
          row_number: 10,
          period: '2026-10',
          category: 'Utilities · Electricity',
          quantity: 1854,
          unit: 'kWh',
          raw_details: { sheet: 'Electricity' },
        },
      ],
    };

    const sheetBatch2: TtvcImportRequest = {
      property_id: 'prop-hotel-a',
      file_name: sharedFileName,
      file_hash: sharedHash,
      imported_by: 'Sustainability Manager',
      headers: ['Period', 'Category', 'Quantity', 'Unit'],
      is_matrix_format: true,
      skip_invalid: true,
      rows: [
        {
          row_number: 15,
          period: '2026-10',
          category: 'Fuel · Diesel',
          quantity: 120,
          unit: 'Litres',
          raw_details: { sheet: 'Generator Fuel' },
        },
      ],
    };

    // 1. Queue both batches from the SAME workbook while offline
    const queued1 = await importTtvcRows({ request: sheetBatch1, isOnline: false });
    const queued2 = await importTtvcRows({ request: sheetBatch2, isOnline: false });

    assert.equal(queued1.status, 'pending');
    assert.equal(queued2.status, 'pending');
    assert.notEqual(queued1.import_job_id, queued2.import_job_id);
    assert.equal(countPendingTtvcImports('prop-hotel-a'), 2);

    const queuedJobs = readPendingTtvcImportsStore().byProperty['prop-hotel-a'] ?? [];
    assert.equal(queuedJobs.length, 2);

    // 2. Replay: Batch 1 receives 201 Created, while Batch 2 fails with HTTP 500
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as TtvcImportRequest;
      if (body.rows[0]?.category === 'Utilities · Electricity') {
        return jsonResponse(201, {
          import_job_id: 'srv-ttvc-sheet1',
          property_id: 'prop-hotel-a',
          file_name: sharedFileName,
          file_hash: sharedHash,
          status: 'completed',
          rows_imported: 1,
          rows_skipped: 0,
          imported_rows: [
            {
              row_number: 10,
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
              raw_details: { sheet: 'Electricity' },
            },
          ],
          skipped_rows: [],
          error_summary: [],
          imported_by: 'Sustainability Manager',
          completed_at: '2026-10-31T12:00:00.000Z',
        });
      }
      return jsonResponse(500, { detail: 'Transient backend failure on sheet 2' });
    }) as typeof fetch;

    const syncRes = await syncPendingTtvcImports({ propertyId: 'prop-hotel-a', isOnline: true });
    assert.equal(syncRes.attempted, 2);
    assert.equal(syncRes.synced, 1);
    assert.equal(syncRes.failed, 1);

    // CRITICAL ASSERTION: Pending count MUST drop from 2 -> 1 (NOT 0), keeping Batch 2's job_id intact!
    const remainingJobs = readPendingTtvcImportsStore().byProperty['prop-hotel-a'] ?? [];
    assert.equal(remainingJobs.length, 1);
    assert.equal(remainingJobs[0].job_id, queued2.import_job_id);
    assert.equal(remainingJobs[0].request.rows[0].category, 'Fuel · Diesel');
    assert.equal(getLedgerEntries().length, 1);

    // 3. Server recovers for Batch 2 -> imports cleanly (not blocked by Batch 1's fingerprint) and drops 1 -> 0
    globalThis.fetch = (async () =>
      jsonResponse(201, {
        import_job_id: 'srv-ttvc-sheet2',
        property_id: 'prop-hotel-a',
        file_name: sharedFileName,
        file_hash: sharedHash,
        status: 'completed',
        rows_imported: 1,
        rows_skipped: 0,
        imported_rows: [
          {
            row_number: 15,
            is_valid: true,
            period: '2026-10',
            property: null,
            category: 'Fuel · Diesel',
            quantity: 120,
            unit: 'Litres',
            cost_lkr: null,
            scope: 'Scope 1',
            display_value: '120 Litres',
            errors: [],
            raw_details: { sheet: 'Generator Fuel' },
          },
        ],
        skipped_rows: [],
        error_summary: [],
        imported_by: 'Sustainability Manager',
        completed_at: '2026-10-31T12:05:00.000Z',
      })) as typeof fetch;

    const secondSync = await syncPendingTtvcImports({ propertyId: 'prop-hotel-a', isOnline: true });
    assert.equal(secondSync.attempted, 1);
    assert.equal(secondSync.synced, 1);
    assert.equal(secondSync.failed, 0);
    assert.equal(countPendingTtvcImports('prop-hotel-a'), 0);
    assert.equal(getLedgerEntries().length, 2);
  });

  // -------------------------------------------------------------------------
  // PR #13 Review Fix: Stable operation_id / Idempotency-Key Across Retry & Reload
  // -------------------------------------------------------------------------

  it('preserves the exact same operation_id and Idempotency-Key across lost-response replay and generates a new ID for a fresh intentional submit', async () => {
    const serverEntries = new Map<string, LpgEntry>();
    const recordedRequests: Array<{ bodyOpId: string | undefined; headerKey: string | null }> = [];
    let attemptCount = 0;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      attemptCount += 1;
      const body = JSON.parse(String(init?.body || '{}')) as LpgEntryCreateInput;
      const headerKey = new Headers(init?.headers).get('Idempotency-Key');
      recordedRequests.push({ bodyOpId: body.operation_id ?? undefined, headerKey });

      const opId = body.operation_id || headerKey || `fallback-${attemptCount}`;
      const opKey = `${body.property_id}::${opId}`;
      let stored = serverEntries.get(opKey);
      if (!stored) {
        stored = {
          id: `srv-lpg-${serverEntries.size + 1}`,
          operation_id: opId,
          property_id: body.property_id,
          period: body.period,
          cylinder_size_kg: body.cylinder_size_kg,
          cylinder_count: body.cylinder_count,
          total_weight_kg: body.cylinder_size_kg * body.cylinder_count,
          unit: 'kg',
          supplier: body.supplier ?? null,
          cost_lkr: body.cost_lkr ?? null,
          recorded_by: body.recorded_by ?? null,
          created_at: '2026-10-25T10:00:00.000Z',
          sync_status: 'synced',
        };
        serverEntries.set(opKey, stored);
      }

      // Attempt 1 simulates a lost response AFTER server commit (network drops before client reads 201)
      if (attemptCount === 1) {
        throw new TypeError('Failed to fetch (connection reset after commit)');
      }

      return jsonResponse(201, stored);
    }) as typeof fetch;

    // 1. First intentional LPG purchase (4 x 37.5 kg = 150 kg): initial POST drops after server commits
    const queuedAfterDrop = await createLpgEntry({
      input: makeLpgInput('prop-hotel-a'),
      isOnline: true,
    });
    assert.equal(queuedAfterDrop.sync_status, 'pending');
    assert.ok(queuedAfterDrop.operation_id && queuedAfterDrop.operation_id.length > 0);
    assert.equal(recordedRequests.length, 1);
    assert.equal(recordedRequests[0].bodyOpId, queuedAfterDrop.operation_id);
    assert.equal(recordedRequests[0].headerKey, queuedAfterDrop.operation_id);

    // Confirm operation_id survives persisted localStorage reload
    const reloadedPending = readLpgStore().byProperty['prop-hotel-a'] ?? [];
    assert.equal(reloadedPending.length, 1);
    assert.equal(reloadedPending[0].operation_id, queuedAfterDrop.operation_id);

    // 2. Offline replay sends the EXACT SAME operation_id & Idempotency-Key -> deduplicated on server (150 kg total)
    const syncResult = await syncPendingLpgEntries({ propertyId: 'prop-hotel-a', isOnline: true });
    assert.equal(syncResult.attempted, 1);
    assert.equal(syncResult.synced, 1);
    assert.equal(syncResult.failed, 0);
    assert.equal(recordedRequests.length, 2);
    assert.equal(recordedRequests[1].bodyOpId, queuedAfterDrop.operation_id);
    assert.equal(recordedRequests[1].headerKey, queuedAfterDrop.operation_id);

    assert.equal(serverEntries.size, 1);
    const localAfterReplay = readLpgStore().byProperty['prop-hotel-a'] ?? [];
    assert.equal(localAfterReplay.length, 1);
    assert.equal(localAfterReplay[0].id, 'srv-lpg-1');
    assert.equal(localAfterReplay[0].sync_status, 'synced');
    assert.equal(localAfterReplay[0].total_weight_kg, 150);
    assert.equal(getLedgerEntries().length, 1);

    // 3. Fresh intentional identical LPG purchase -> MUST generate a NEW distinct operation_id (300 kg total)
    const secondIntentional = await createLpgEntry({
      input: makeLpgInput('prop-hotel-a'),
      isOnline: true,
    });
    assert.equal(secondIntentional.sync_status, 'synced');
    assert.ok(secondIntentional.operation_id && secondIntentional.operation_id.length > 0);
    assert.notEqual(secondIntentional.operation_id, queuedAfterDrop.operation_id);
    assert.notEqual(secondIntentional.id, 'srv-lpg-1');
    assert.equal(recordedRequests.length, 3);
    assert.equal(recordedRequests[2].bodyOpId, secondIntentional.operation_id);
    assert.equal(recordedRequests[2].headerKey, secondIntentional.operation_id);

    assert.equal(serverEntries.size, 2);
    const localAfterSecond = readLpgStore().byProperty['prop-hotel-a'] ?? [];
    assert.equal(localAfterSecond.length, 2);
    assert.equal(
      localAfterSecond.reduce((sum, item) => sum + item.total_weight_kg, 0),
      300,
    );
    assert.equal(getLedgerEntries().length, 2);
  });

  it('rejects HTTP 409 idempotency conflict cleanly without local fallback or ledger mutation', async () => {
    globalThis.fetch = (async () =>
      jsonResponse(409, {
        detail: 'Idempotency conflict for operation_id op-1: a different LPG payload was already recorded.',
      })) as typeof fetch;

    await assert.rejects(
      () => createLpgEntry({ input: makeLpgInput('prop-hotel-a'), isOnline: true }),
      (err: unknown) => err instanceof LpgTtvcHttpError && err.status === 409,
    );

    assert.deepEqual(readLpgStore().byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
  });
});
