import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  createScope3Entry,
  DEMO_SCOPE3_ENTRIES,
  ENTRIES_STORAGE_KEY,
  fetchScope3Entries,
  readScope3Store,
  Scope3HttpError,
  Scope3StorageError,
} from '../src/services/scope3Service';
import { clearLedgerEntries, getLedgerEntries } from '../src/services/ledgerStore';
import { Scope3Entry, Scope3EntryCreateInput, STARTER_FOOD_CATEGORIES } from '../src/types/scope3';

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
});
