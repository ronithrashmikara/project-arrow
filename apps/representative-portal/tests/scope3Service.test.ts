import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  countPendingScope3Entries,
  createScope3Entry,
  DEMO_SCOPE3_ENTRIES,
  ENTRIES_STORAGE_KEY,
  fetchScope3Entries,
  readScope3Store,
  Scope3HttpError,
  Scope3StorageError,
  syncPendingScope3Entries,
} from '../src/services/scope3Service';
import {
  addLedgerEntry,
  clearLedgerEntries,
  getLedgerEntries,
  syncOfflineManualEntries,
} from '../src/services/ledgerStore';
import { Scope3Entry, Scope3EntryCreateInput, STARTER_FOOD_CATEGORIES } from '../src/types/scope3';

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

function makeFoodInput(propertyId: string): Scope3EntryCreateInput {
  return {
    property_id: propertyId,
    category: 'food',
    period: '2026-10-01',
    food_category_id: 1,
    quantity_kg: 50,
    supplier: 'Local Agro',
    cost_lkr: 12000,
    recorded_by: 'Rep A',
  };
}

describe('scope3Service — HTTP error handling, cache reconciliation, quota errors & demo separation', () => {
  beforeEach(() => {
    memoryStorage.throwOnSet = null;
    memoryStorage.throwOnKey = null;
    memoryStorage.clear();
    clearLedgerEntries();
  });

  it('rejects HTTP 403 without creating local pending entries or Confirmed Ledger entries', async () => {
    globalThis.fetch = (async () =>
      jsonResponse(403, { detail: 'Write access denied for property prop-hotel-b.' })) as typeof fetch;

    await assert.rejects(
      () =>
        createScope3Entry({
          input: makeFoodInput('prop-hotel-b'),
          foodCategories: STARTER_FOOD_CATEGORIES,
          isOnline: true,
        }),
      (err: unknown) => err instanceof Scope3HttpError && err.status === 403,
    );

    const store = readScope3Store();
    assert.deepEqual(store.byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
  });

  it('rejects HTTP 422 (with arbitrary custom detail) without local fallback or Confirmed Ledger entry', async () => {
    globalThis.fetch = (async () =>
      jsonResponse(422, { detail: 'Unprocessable domain rule violation.' })) as typeof fetch;

    await assert.rejects(
      () =>
        createScope3Entry({
          input: makeFoodInput('prop-hotel-a'),
          foodCategories: STARTER_FOOD_CATEGORIES,
          isOnline: true,
        }),
      (err: unknown) => err instanceof Scope3HttpError && err.status === 422,
    );

    const store = readScope3Store();
    assert.deepEqual(store.byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
  });

  it('rejects HTTP 500 server failure without silently queueing locally or mutating ledger', async () => {
    globalThis.fetch = (async () =>
      jsonResponse(500, { detail: 'Internal database outage' })) as typeof fetch;

    await assert.rejects(
      () =>
        createScope3Entry({
          input: makeFoodInput('prop-hotel-a'),
          foodCategories: STARTER_FOOD_CATEGORIES,
          isOnline: true,
        }),
      (err: unknown) => err instanceof Scope3HttpError && err.status === 500,
    );

    assert.deepEqual(readScope3Store().byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
  });

  it('queues genuine network/transport TypeError as pending and preserves pending + other-property entries on reconnect', async () => {
    // 1. Network drop (fetch TypeError) while creating entry for Property A -> saved as pending
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const pendingA = await createScope3Entry({
      input: makeFoodInput('prop-hotel-a'),
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: true,
    });
    assert.equal(pendingA.sync_status, 'pending');

    // 2. Offline entry saved for Property B
    const pendingB = await createScope3Entry({
      input: makeFoodInput('prop-hotel-b'),
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: false,
    });
    assert.equal(pendingB.sync_status, 'pending');

    // 3. Reconnect: API returns a non-empty list for Property A (without pendingA yet)
    const remoteA: Scope3Entry = {
      id: 'srv-a-001',
      property_id: 'prop-hotel-a',
      category: 'waste',
      period: '2026-10-01',
      quantity: 90,
      unit: 'kg',
      display_label: 'Organic Waste',
      sub_label: 'Composting',
      created_at: '2026-10-20T10:00:00.000Z',
      sync_status: 'synced',
    };

    globalThis.fetch = (async () => jsonResponse(200, [remoteA])) as typeof fetch;

    const fetchedA = await fetchScope3Entries('prop-hotel-a', true);
    assert.equal(fetchedA.fromBackend, true);
    assert.equal(fetchedA.isDemo, false);
    assert.equal(fetchedA.entries.length, 2);
    assert.ok(fetchedA.entries.some((e) => e.id === 'srv-a-001' && e.sync_status === 'synced'));
    assert.ok(fetchedA.entries.some((e) => e.id === pendingA.id && e.sync_status === 'pending'));

    // Property B's cached/pending entries MUST remain intact in storage
    const storeAfterA = readScope3Store();
    assert.equal(storeAfterA.byProperty['prop-hotel-b']?.length, 1);
    assert.equal(storeAfterA.byProperty['prop-hotel-b']?.[0].id, pendingB.id);

    // 4. Once server returns pendingA's stable ID, reconcile upgrades it to synced without duplicating
    const syncedA: Scope3Entry = { ...pendingA, sync_status: 'synced' };
    globalThis.fetch = (async () => jsonResponse(200, [remoteA, syncedA])) as typeof fetch;

    const reconciledA = await fetchScope3Entries('prop-hotel-a', true);
    assert.equal(reconciledA.entries.length, 2);
    const matched = reconciledA.entries.find((e) => e.id === pendingA.id);
    assert.equal(matched?.sync_status, 'synced');
  });

  it('surfaces localStorage QuotaExceededError explicitly instead of reporting save success', async () => {
    const quotaErr = new Error('QuotaExceededError: Storage limit exceeded');
    quotaErr.name = 'QuotaExceededError';
    memoryStorage.throwOnSet = quotaErr;

    await assert.rejects(
      () =>
        createScope3Entry({
          input: makeFoodInput('prop-hotel-a'),
          foodCategories: STARTER_FOOD_CATEGORIES,
          isOnline: false,
        }),
      (err: unknown) => err instanceof Scope3StorageError,
    );

    // Must not falsely record a Confirmed Ledger entry when local persistence failed
    memoryStorage.throwOnSet = null;
    assert.equal(getLedgerEntries().length, 0);
  });

  it('keeps an empty ([]) 200 API response strictly distinct from demo rows', async () => {
    globalThis.fetch = (async () => jsonResponse(200, [])) as typeof fetch;

    const liveEmpty = await fetchScope3Entries('prop-cinnamon-wild-yala', true, {
      allowDemoFallback: true,
    });
    assert.equal(liveEmpty.fromBackend, true);
    assert.equal(liveEmpty.isDemo, false);
    assert.deepEqual(liveEmpty.entries, []);

    // Confirm no demo rows leaked into localStorage
    const storedRaw = memoryStorage.getItem(ENTRIES_STORAGE_KEY);
    assert.ok(storedRaw !== null);
    assert.deepEqual(readScope3Store().byProperty['prop-cinnamon-wild-yala'], []);

    // Only offline + explicit opt-in returns read-only demo rows (still never written to storage)
    memoryStorage.clear();
    const offlineDemo = await fetchScope3Entries('prop-cinnamon-wild-yala', false, {
      allowDemoFallback: true,
    });
    assert.equal(offlineDemo.fromBackend, false);
    assert.equal(offlineDemo.isDemo, true);
    assert.equal(offlineDemo.entries.length, DEMO_SCOPE3_ENTRIES.length);
    assert.equal(memoryStorage.getItem(ENTRIES_STORAGE_KEY), null);
  });

  it('syncOfflineManualEntries() excludes Scope 3 rows so zero network calls never mark Scope 3 ledger rows synced', async () => {
    // 1. Queue an offline Scope 3 entry
    const offlineScope3 = await createScope3Entry({
      input: makeFoodInput('prop-hotel-a'),
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: false,
    });
    assert.equal(offlineScope3.sync_status, 'pending');

    // 2. Also add a non-Scope-3 legacy manual ledger entry queued offline
    addLedgerEntry({
      id: 'manual-legacy-01',
      source: 'manual_entry',
      category: 'Sub-Meter Electricity',
      scope: 'Scope 2',
      summaryValue: '120 kWh',
      numericValue: 120,
      unit: 'kWh',
      periodOrDate: '2026-10',
      submittedBy: 'Rep A',
      timestamp: '2026-10-20T10:00:00.000Z',
      evidenceHash: 'a'.repeat(64),
      syncStatus: 'queued_offline',
      details: { sub_meter: 'Kitchen' },
    });

    // Ensure fetch is never called
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('Unexpected fetch during syncOfflineManualEntries');
    }) as typeof fetch;

    const promotedCount = syncOfflineManualEntries();
    assert.equal(promotedCount, 1);
    assert.equal(fetchCalls, 0);

    const ledger = getLedgerEntries();
    const scope3Row = ledger.find((e) => e.id === `scope3-${offlineScope3.id}`);
    const legacyRow = ledger.find((e) => e.id === 'manual-legacy-01');

    assert.equal(legacyRow?.syncStatus, 'synced');
    assert.equal(scope3Row?.syncStatus, 'queued_offline');
    assert.equal(countPendingScope3Entries('prop-hotel-a'), 1);
  });

  it('failed replay (offline, network error, 401, 403, 422, 500) leaves both Scope 3 and Ledger stores un-promoted with zero duplicates', async () => {
    const pending = await createScope3Entry({
      input: makeFoodInput('prop-hotel-a'),
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: false,
    });

    // Offline replay must do zero network calls and zero promotions
    let offlineFetchCalls = 0;
    globalThis.fetch = (async () => {
      offlineFetchCalls += 1;
      return jsonResponse(201, {});
    }) as typeof fetch;
    const offlineResult = await syncPendingScope3Entries({ isOnline: false });
    assert.equal(offlineResult.attempted, 0);
    assert.equal(offlineFetchCalls, 0);

    const failureScenarios: Array<{ label: string; handler: () => Promise<Response> }> = [
      {
        label: 'network TypeError',
        handler: async () => {
          throw new TypeError('Failed to fetch');
        },
      },
      {
        label: 'HTTP 401',
        handler: async () => jsonResponse(401, { detail: 'Authentication required.' }),
      },
      {
        label: 'HTTP 403',
        handler: async () => jsonResponse(403, { detail: 'Write access denied.' }),
      },
      {
        label: 'HTTP 422',
        handler: async () => jsonResponse(422, { detail: 'Validation error.' }),
      },
      {
        label: 'HTTP 500',
        handler: async () => jsonResponse(500, { detail: 'Internal server error.' }),
      },
    ];

    for (const scenario of failureScenarios) {
      globalThis.fetch = scenario.handler as typeof fetch;
      const result = await syncPendingScope3Entries({ propertyId: 'prop-hotel-a', isOnline: true });

      assert.equal(result.attempted, 1, scenario.label);
      assert.equal(result.synced, 0, scenario.label);
      assert.equal(result.failed, 1, scenario.label);
      assert.equal(result.errors.length, 1, scenario.label);

      const storeRows = readScope3Store().byProperty['prop-hotel-a'] ?? [];
      assert.equal(storeRows.length, 1, `${scenario.label}: no duplicate Scope 3 rows`);
      assert.equal(storeRows[0].id, pending.id, scenario.label);
      assert.equal(storeRows[0].sync_status, 'pending', scenario.label);

      const ledgerRows = getLedgerEntries();
      assert.equal(ledgerRows.length, 1, `${scenario.label}: no duplicate Ledger rows`);
      assert.equal(ledgerRows[0].id, `scope3-${pending.id}`, scenario.label);
      assert.equal(ledgerRows[0].syncStatus, 'queued_offline', scenario.label);
    }
  });

  it('successful 2xx replay transitions both Scope 3 and Ledger stores to synced and is idempotent on retry', async () => {
    const pending = await createScope3Entry({
      input: makeFoodInput('prop-hotel-a'),
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: false,
    });
    assert.equal(countPendingScope3Entries('prop-hotel-a'), 1);

    let postCalls = 0;
    const serverEntry: Scope3Entry = {
      ...pending,
      id: 'srv-uuid-food-9001',
      created_at: '2026-10-21T12:00:00.000Z',
      sync_status: 'synced',
    };
    delete serverEntry.client_id;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      postCalls += 1;
      assert.equal(init?.method, 'POST');
      return jsonResponse(201, serverEntry);
    }) as typeof fetch;

    // First replay -> 2xx ack transitions BOTH stores
    const firstSync = await syncPendingScope3Entries({
      propertyId: 'prop-hotel-a',
      isOnline: true,
    });
    assert.equal(firstSync.attempted, 1);
    assert.equal(firstSync.synced, 1);
    assert.equal(firstSync.failed, 0);
    assert.equal(firstSync.errors.length, 0);
    assert.equal(postCalls, 1);

    const storeRows = readScope3Store().byProperty['prop-hotel-a'] ?? [];
    assert.equal(storeRows.length, 1);
    assert.equal(storeRows[0].id, 'srv-uuid-food-9001');
    assert.equal(storeRows[0].client_id, pending.id);
    assert.equal(storeRows[0].sync_status, 'synced');
    assert.equal(countPendingScope3Entries('prop-hotel-a'), 0);

    const ledgerRows = getLedgerEntries();
    assert.equal(ledgerRows.length, 1);
    assert.equal(ledgerRows[0].id, `scope3-${pending.id}`);
    assert.equal(ledgerRows[0].syncStatus, 'synced');
    assert.equal(ledgerRows[0].details.server_entry_id, 'srv-uuid-food-9001');

    // Second replay -> idempotent (0 network calls, 0 duplicates in either store)
    const secondSync = await syncPendingScope3Entries({
      propertyId: 'prop-hotel-a',
      isOnline: true,
    });
    assert.equal(secondSync.attempted, 0);
    assert.equal(secondSync.synced, 0);
    assert.equal(secondSync.failed, 0);
    assert.equal(postCalls, 1);
    assert.equal(readScope3Store().byProperty['prop-hotel-a']?.length, 1);
    assert.equal(getLedgerEntries().length, 1);
  });

  it('rolls back local Scope 3 store and throws Scope3StorageError if Confirmed Ledger persistence fails on quota', async () => {
    const quotaErr = new Error('QuotaExceededError: Ledger storage full');
    quotaErr.name = 'QuotaExceededError';
    memoryStorage.throwOnKey = {
      key: 'project_arrow_confirmed_ledger_v1',
      error: quotaErr,
    };

    await assert.rejects(
      () =>
        createScope3Entry({
          input: makeFoodInput('prop-hotel-a'),
          foodCategories: STARTER_FOOD_CATEGORIES,
          isOnline: false,
        }),
      (err: unknown) => err instanceof Scope3StorageError,
    );

    memoryStorage.throwOnKey = null;
    assert.deepEqual(readScope3Store().byProperty, {});
    assert.equal(getLedgerEntries().length, 0);
  });
});
