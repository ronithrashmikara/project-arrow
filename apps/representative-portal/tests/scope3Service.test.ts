import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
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
  parseReceiptDraftToScope3Suggestions,
  saveScope3Batch,
  scanScope3Receipt,
} from '../src/services/scope3ReceiptOcr';
import {
  addLedgerEntry,
  clearLedgerEntries,
  getLedgerEntries,
  syncOfflineManualEntries,
} from '../src/services/ledgerStore';
import { DraftExtractionResult } from '../src/types/ocr';
import {
  Scope3Entry,
  Scope3EntryCreateInput,
  Scope3EvidenceAttachment,
  STARTER_FOOD_CATEGORIES,
} from '../src/types/scope3';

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
    this.map.set(key, String(value));
  }
}

const memoryStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  value: memoryStorage,
  configurable: true,
  writable: true,
});

const originalFetch = globalThis.fetch;

const SHARED_EVIDENCE: Scope3EvidenceAttachment = {
  file_name: 'tissa_wholesale_receipt.jpg',
  file_hash: 'a'.repeat(64),
  file_url: 'data:image/jpeg;base64,ZmFrZQ==',
  mime_type: 'image/jpeg',
  file_size_bytes: 20480,
  uploaded_by: 'Chef Nimal',
  uploaded_at: '2026-12-20T09:00:00.000Z',
};

describe('Scope 3 Multi-Item Batch Entry & Receipt OCR Pre-fill', () => {
  beforeEach(() => {
    memoryStorage.throwOnSet = null;
    memoryStorage.throwOnKey = null;
    memoryStorage.clear();
    clearLedgerEntries();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('saves a multi-item food batch with distinct operation_ids, Idempotency-Key headers, and shared evidence', async () => {
    const capturedPosts: {
      body: Record<string, unknown>;
      idempotencyKey: string | null;
    }[] = [];

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body || '{}'));
      capturedPosts.push({
        body,
        idempotencyKey: headers.get('Idempotency-Key'),
      });

      const cat =
        STARTER_FOOD_CATEGORIES.find((c) => c.id === body.food_category_id) ||
        STARTER_FOOD_CATEGORIES[0];

      return new Response(
        JSON.stringify({
          id: `srv-food-${capturedPosts.length}`,
          operation_id: body.operation_id,
          property_id: body.property_id,
          category: 'food',
          period: body.period,
          quantity: body.quantity_kg,
          unit: 'kg',
          display_label: cat.name,
          sub_label: body.supplier || 'Food Purchase',
          estimated_co2e_kg: Number((body.quantity_kg * cat.default_factor_kg_co2e).toFixed(2)),
          food_category_id: cat.id,
          food_category_name: cat.name,
          supplier: body.supplier,
          cost_lkr: body.cost_lkr,
          notes: body.notes,
          recorded_by: body.recorded_by,
          evidence: body.evidence,
          created_at: '2026-12-20T09:15:00.000Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const batchItems: Scope3EntryCreateInput[] = [
      {
        property_id: 'prop-luna-laguna',
        category: 'food',
        period: '2026-12-01',
        food_category_id: 1, // White & Red Rice
        quantity_kg: 20,
        supplier: 'Tissamaharama Wholesale Market',
        cost_lkr: 4800,
        recorded_by: 'Chef Nimal',
        notes: 'Invoice #9921',
        evidence: SHARED_EVIDENCE,
      },
      {
        property_id: 'prop-luna-laguna',
        category: 'food',
        period: '2026-12-01',
        food_category_id: 14, // Chicken & Poultry
        quantity_kg: 12,
        supplier: 'Tissamaharama Wholesale Market',
        cost_lkr: 15600,
        recorded_by: 'Chef Nimal',
        notes: 'Invoice #9921',
        evidence: SHARED_EVIDENCE,
      },
      {
        property_id: 'prop-luna-laguna',
        category: 'food',
        period: '2026-12-01',
        food_category_id: 4, // Fresh Vegetables (Local)
        quantity_kg: 10,
        supplier: 'Tissamaharama Wholesale Market',
        cost_lkr: 3500,
        recorded_by: 'Chef Nimal',
        notes: 'Invoice #9921',
        evidence: SHARED_EVIDENCE,
      },
    ];

    const result = await saveScope3Batch({
      items: batchItems,
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: true,
    });

    assert.equal(result.failedItems.length, 0);
    assert.equal(result.savedEntries.length, 3);
    assert.equal(result.totalQuantity, 42);
    assert.equal(result.totalCostLkr, 23900);
    assert.equal(result.summaryMessage, 'Saved 3 food entries (42 kg total) for 2026-12');

    // Every line item MUST get a distinct, non-empty operation_id and matching Idempotency-Key header
    assert.equal(capturedPosts.length, 3);
    const opIds = capturedPosts.map((p) => String(p.body.operation_id || ''));
    assert.equal(new Set(opIds).size, 3);
    for (const post of capturedPosts) {
      assert.ok(post.idempotencyKey && post.idempotencyKey.length > 0);
      assert.equal(post.idempotencyKey, post.body.operation_id);
      assert.equal(
        (post.body.evidence as Scope3EvidenceAttachment | undefined)?.file_hash,
        SHARED_EVIDENCE.file_hash,
      );
    }

    // Confirmed Ledger records all 3 entries with shared receipt evidence hash
    const ledger = getLedgerEntries();
    assert.equal(ledger.length, 3);
    assert.ok(ledger.every((entry) => entry.evidenceHash === SHARED_EVIDENCE.file_hash));
  });

  it('saves multi-item batch locally with distinct operation_ids when offline', async () => {
    const batchItems: Scope3EntryCreateInput[] = [
      {
        property_id: 'prop-luna-laguna',
        category: 'food',
        period: '2026-12-01',
        food_category_id: 1,
        quantity_kg: 15,
        supplier: 'Local Co-op',
        recorded_by: 'Staff A',
        evidence: SHARED_EVIDENCE,
      },
      {
        property_id: 'prop-luna-laguna',
        category: 'food',
        period: '2026-12-01',
        food_category_id: 15,
        quantity_kg: 7.5,
        supplier: 'Local Co-op',
        recorded_by: 'Staff A',
        evidence: SHARED_EVIDENCE,
      },
    ];

    const result = await saveScope3Batch({
      items: batchItems,
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: false,
    });

    assert.equal(result.savedEntries.length, 2);
    assert.equal(result.totalQuantity, 22.5);
    assert.equal(new Set(result.savedEntries.map((e) => e.operation_id)).size, 2);
    assert.ok(result.savedEntries.every((e) => e.sync_status === 'pending'));
    assert.equal(getLedgerEntries().length, 2);
  });

  it('parses OCR receipt suggestions conservatively for HITL review and NEVER auto-saves', async () => {
    let postCalls = 0;
    globalThis.fetch = (async () => {
      postCalls += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const mockDraft: DraftExtractionResult = {
      document_id: 'doc-receipt-01',
      status: 'pending_review',
      document_type: 'general_expense',
      overall_confidence: 0.78,
      requires_human_confirmation: true,
      low_confidence_fields: ['total_amount'],
      raw_full_text: [
        'Tissamaharama Fresh Agro Mart',
        'White Samba Rice 25 kg 6,250.00',
        'Broiler Chicken 8.5 kg 11,050.00',
        'Carrots & Beans Veg 5000 g 2,100.00',
        'Grand Total Rs. 19,400.00',
      ].join('\n'),
      fields: {
        total_amount: {
          field_name: 'total_amount',
          raw_text: '19,400.00',
          normalized_value: 19400,
          confidence: 0.76,
          is_low_confidence: true,
          needs_review: true,
          engine: 'trocr',
        },
      },
      created_at: '2026-12-20T10:00:00.000Z',
    };

    const fakeFile = new File(['fake-image-bytes'], 'market_receipt.jpg', {
      type: 'image/jpeg',
    });

    const suggestion = await scanScope3Receipt({
      file: fakeFile,
      isOnline: true,
      foodCategories: STARTER_FOOD_CATEGORIES,
      extractFn: async () => mockDraft,
    });

    assert.equal(suggestion.status, 'ready');
    assert.equal(suggestion.supplier, 'Tissamaharama Fresh Agro Mart');
    assert.equal(suggestion.supplier_needs_review, true);
    assert.equal(suggestion.total_cost_lkr, 19400);
    assert.equal(suggestion.total_cost_needs_review, true);

    assert.equal(suggestion.food_items.length, 3);
    assert.equal(suggestion.food_items[0].food_category_id, 1); // Rice
    assert.equal(suggestion.food_items[0].quantity_kg, 25);
    assert.equal(suggestion.food_items[0].cost_lkr, 6250);
    assert.equal(suggestion.food_items[0].needs_review, true);

    assert.equal(suggestion.food_items[1].food_category_id, 14); // Chicken
    assert.equal(suggestion.food_items[1].quantity_kg, 8.5);
    assert.equal(suggestion.food_items[1].cost_lkr, 11050);
    assert.equal(suggestion.food_items[1].needs_review, true);

    assert.equal(suggestion.food_items[2].food_category_id, 4); // Fresh Vegetables
    assert.equal(suggestion.food_items[2].quantity_kg, 5); // 5000 g -> 5 kg
    assert.equal(suggestion.food_items[2].cost_lkr, 2100);
    assert.equal(suggestion.food_items[2].needs_review, true);

    // Strictly HITL: zero auto-saves to backend or Confirmed Ledger
    assert.equal(postCalls, 0);
    assert.equal(getLedgerEntries().length, 0);
  });

  it('degrades gracefully when offline, when OCR backend fails, or when OCR returns empty text', async () => {
    const fakeFile = new File(['fake'], 'blurry_receipt.jpg', { type: 'image/jpeg' });

    // 1. Offline
    const offlineResult = await scanScope3Receipt({
      file: fakeFile,
      isOnline: false,
      foodCategories: STARTER_FOOD_CATEGORIES,
    });
    assert.equal(offlineResult.status, 'offline');
    assert.match(offlineResult.message, /offline/i);
    assert.equal(offlineResult.food_items.length, 0);

    // 2. Backend failure / 503 / network TypeError
    const failedResult = await scanScope3Receipt({
      file: fakeFile,
      isOnline: true,
      foodCategories: STARTER_FOOD_CATEGORIES,
      extractFn: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    assert.equal(failedResult.status, 'failed');
    assert.match(failedResult.message, /manually/i);
    assert.equal(failedResult.food_items.length, 0);

    // 3. Empty / low-confidence unreadable OCR output
    const emptyDraft: DraftExtractionResult = {
      document_id: 'doc-empty',
      status: 'pending_review',
      document_type: 'general_expense',
      overall_confidence: 0.22,
      requires_human_confirmation: true,
      low_confidence_fields: [],
      raw_full_text: 'CASH RECEIPT\n---',
      fields: {},
      created_at: '2026-12-20T10:05:00.000Z',
    };
    const emptyResult = parseReceiptDraftToScope3Suggestions(
      emptyDraft,
      STARTER_FOOD_CATEGORIES,
    );
    assert.equal(emptyResult.status, 'empty');
    assert.match(emptyResult.message, /manually/i);
    assert.equal(emptyResult.food_items.length, 0);
  });

  it('accurately parses a real Cargills Food City 2-line POS receipt with category mapping, non-food filtering, and NET TOTAL', () => {
    const cargillsDraft: DraftExtractionResult = {
      document_id: 'doc-cargills-01',
      status: 'pending_review',
      document_type: 'general_expense',
      overall_confidence: 0.86,
      requires_human_confirmation: true,
      low_confidence_fields: [],
      raw_full_text: [
        'CARGILLS FOOD CITY - COLOMBO',
        'TAX INVOICE / CASH RECEIPT',
        'ITEM                QTY   PRICE   AMOUNT',
        '1. Keeri Samba Rice 5kg',
        '1.00 1300.00 1300.00',
        '2. Anchor Milk Powder 400g',
        '2.00 1080.00 2160.00',
        '3. Red Dhal Bulk 1kg',
        '1.50 340.00 510.00',
        '4. White Sugar 1kg',
        '2.00 265.00 530.00',
        '5. Marie Biscuits 80g',
        '3.00 110.00 330.00',
        '6. Sunlight Soap 115g',
        '2.00 135.00 270.00',
        'SUBTOTAL: Rs. 5,100.00',
        'DISCOUNT: Rs. -100.00',
        'NET TOTAL: Rs. 5,000.00',
      ].join('\n'),
      fields: {
        // Simulate backend generic parser grabbing SUBTOTAL instead of NET TOTAL;
        // receipt parser MUST still prioritize NET TOTAL (5000) over SUBTOTAL (5100).
        total_amount: {
          field_name: 'total_amount',
          raw_text: '5,100.00',
          normalized_value: 5100,
          confidence: 0.88,
          is_low_confidence: false,
          needs_review: true,
          engine: 'paddleocr',
        },
      },
      created_at: '2026-12-30T00:15:00.000Z',
    };

    const suggestion = parseReceiptDraftToScope3Suggestions(
      cargillsDraft,
      STARTER_FOOD_CATEGORIES,
    );

    assert.equal(suggestion.status, 'ready');
    assert.equal(suggestion.supplier, 'CARGILLS FOOD CITY - COLOMBO');
    assert.equal(suggestion.supplier_needs_review, true);

    // Must prefer NET TOTAL (5000) over SUBTOTAL (5100)
    assert.equal(suggestion.total_cost_lkr, 5000);
    assert.equal(suggestion.total_cost_needs_review, true);

    // Sunlight Soap MUST be excluded as non-food and reported in skipped_non_food_items + warning banner
    assert.equal(suggestion.food_items.length, 5);
    assert.deepEqual(suggestion.skipped_non_food_items, ['Sunlight Soap 115g']);
    assert.match(suggestion.message, /Skipped 1 non-food item/i);
    assert.match(suggestion.message, /Sunlight Soap/i);

    // Exact pack_weight_kg * qty quantities
    assert.deepEqual(
      suggestion.food_items.map((item) => item.quantity_kg),
      [5, 0.8, 1.5, 2, 0.24],
    );

    // Exact per-item LKR costs from line amounts
    assert.deepEqual(
      suggestion.food_items.map((item) => item.cost_lkr),
      [1300, 2160, 510, 530, 330],
    );

    // Accurate non-rice category mapping across all 5 supermarket items
    assert.equal(suggestion.food_items[0].food_category_id, 1);  // White & Red Rice
    assert.equal(suggestion.food_items[1].food_category_id, 19); // Fresh Milk & Buffalo Curd (Dairy)
    assert.equal(suggestion.food_items[2].food_category_id, 9);  // Lentils & Pulses (Dhal / Chickpeas)
    assert.equal(suggestion.food_items[3].food_category_id, 23); // Sugar & Jaggery
    assert.equal(suggestion.food_items[4].food_category_id, 3);  // Bread & Bakery Products (Biscuits)

    // Every single OCR-matched item MUST keep needs_review: true
    assert.ok(suggestion.food_items.every((item) => item.needs_review === true));

    // Zero auto-saves to Confirmed Ledger
    assert.equal(getLedgerEntries().length, 0);
  });

  it('repairs thermal-receipt OCR confusions (l->1, o->0, s->5) during category matching without mutating raw text', () => {
    const noisyThermalDraft: DraftExtractionResult = {
      document_id: 'doc-cargills-noisy-02',
      status: 'pending_review',
      document_type: 'general_expense',
      overall_confidence: 0.88,
      requires_human_confirmation: true,
      low_confidence_fields: [],
      raw_full_text: [
        'CARGILLS FOOD CITY',
        '2. Anchor Mi1k Powder 400g',
        '2.00 1080.00 2160.00',
        '3. Red Dha1 Bulk 1kg',
        '1.50 340.00 510.00',
        '4. Mystery Local Specia1 1kg',
        '1.00 450.00 450.00',
        '6. Sun1ight S0ap 115g',
        '1.00 135.00 135.00',
        'NET TOTAL: Rs. 3,255.00',
      ].join('\n'),
      fields: {},
      created_at: '2026-12-30T00:35:00.000Z',
    };

    const suggestion = parseReceiptDraftToScope3Suggestions(
      noisyThermalDraft,
      STARTER_FOOD_CATEGORIES,
    );

    assert.equal(suggestion.status, 'ready');
    assert.equal(suggestion.food_items.length, 3);
    assert.deepEqual(suggestion.skipped_non_food_items, ['Sun1ight S0ap 115g']);

    // Anchor Mi1k Powder -> Dairy (id 19), preserving raw source_line text
    assert.equal(suggestion.food_items[0].food_category_id, 19);
    assert.equal(suggestion.food_items[0].quantity_kg, 0.8);
    assert.equal(suggestion.food_items[0].cost_lkr, 2160);
    assert.match(suggestion.food_items[0].source_line, /Anchor Mi1k Powder 400g/);

    // Red Dha1 Bulk -> Lentils & Pulses (id 9), NOT Rice (id 1)
    assert.equal(suggestion.food_items[1].food_category_id, 9);
    assert.notEqual(suggestion.food_items[1].food_category_id, 1);
    assert.equal(suggestion.food_items[1].quantity_kg, 1.5);
    assert.equal(suggestion.food_items[1].cost_lkr, 510);
    assert.match(suggestion.food_items[1].source_line, /Red Dha1 Bulk 1kg/);

    // Unmatched item gets conservative low-confidence review state (<= 0.55) and explicit label
    assert.equal(suggestion.food_items[2].needs_review, true);
    assert.ok(suggestion.food_items[2].confidence <= 0.55);
    assert.match(suggestion.food_items[2].matched_label, /Unmatched/i);
  });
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

  it('sends the same operation_id across a lost-response initial POST and replay retry (1 server row, 1 ledger row, 10 kg total)', async () => {
    const laundryInput: Scope3EntryCreateInput = {
      property_id: 'prop-hotel-a',
      category: 'laundry',
      period: '2026-10-01',
      linen_weight_kg: 10,
      vendor_name: 'Southern Linen Care',
      recorded_by: 'Rep A',
    };

    // Simulated backend idempotency store keyed by (property_id, operation_id)
    const serverByOpKey = new Map<string, Scope3Entry>();
    const serverRows: Scope3Entry[] = [];
    const observedBodyOpIds: string[] = [];
    const observedHeaderKeys: string[] = [];
    let attempt = 0;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      attempt += 1;
      const body = JSON.parse(String(init?.body || '{}')) as Scope3EntryCreateInput;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const opId = body.operation_id || '';
      const headerKey = headers['Idempotency-Key'] || '';
      observedBodyOpIds.push(opId);
      observedHeaderKeys.push(headerKey);

      assert.ok(opId.length > 0, 'operation_id must be generated before first POST');
      assert.equal(headerKey, opId, 'Idempotency-Key header must match operation_id');

      const dedupKey = `${body.property_id}::${opId}`;
      let committed = serverByOpKey.get(dedupKey);
      if (!committed) {
        committed = {
          id: `srv-laundry-${serverRows.length + 1}`,
          property_id: body.property_id,
          operation_id: opId,
          category: 'laundry',
          period: body.period,
          quantity: body.linen_weight_kg || 0,
          unit: 'kg',
          display_label: 'Outsourced Laundry',
          sub_label: body.vendor_name || '',
          vendor_name: body.vendor_name || '',
          recorded_by: body.recorded_by || 'Rep A',
          created_at: '2026-10-21T10:00:00.000Z',
          sync_status: 'synced',
        };
        serverByOpKey.set(dedupKey, committed);
        serverRows.push(committed);
      }

      // Attempt 1: server COMMITTED the 10 kg entry, but the response was lost in transit!
      if (attempt === 1) {
        throw new TypeError('Failed to fetch (response lost after server commit)');
      }

      // Attempt 2: replay returns the existing server entry without duplicating
      return jsonResponse(201, committed);
    }) as typeof fetch;

    // 1. Initial POST commits on server, drops response -> queued locally as pending with same operation_id
    const pendingEntry = await createScope3Entry({
      input: laundryInput,
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: true,
    });
    assert.equal(pendingEntry.sync_status, 'pending');
    assert.equal(pendingEntry.operation_id, observedBodyOpIds[0]);
    assert.equal(serverRows.length, 1);

    // 2. Replay sends exact same operation_id -> server returns existing row; 1 local row, 1 ledger row, 10 kg total
    const syncRes = await syncPendingScope3Entries({ propertyId: 'prop-hotel-a', isOnline: true });
    assert.equal(syncRes.attempted, 1);
    assert.equal(syncRes.synced, 1);
    assert.equal(syncRes.failed, 0);

    assert.equal(observedBodyOpIds.length, 2);
    assert.equal(observedBodyOpIds[0], observedBodyOpIds[1]);
    assert.equal(observedHeaderKeys[0], observedHeaderKeys[1]);

    // Zero duplicate rows on server, local store, or Confirmed Ledger (10 kg total)
    assert.equal(serverRows.length, 1);
    assert.equal(
      serverRows.reduce((sum, r) => sum + r.quantity, 0),
      10,
    );

    const localRows = readScope3Store().byProperty['prop-hotel-a'] ?? [];
    assert.equal(localRows.length, 1);
    assert.equal(localRows[0].sync_status, 'synced');
    assert.equal(localRows[0].quantity, 10);

    const ledgerRows = getLedgerEntries();
    assert.equal(ledgerRows.length, 1);
    assert.equal(ledgerRows[0].syncStatus, 'synced');
    assert.equal(ledgerRows[0].numericValue, 10);
  });

  it('creates distinct entries with distinct operation_ids for separate intentional submissions with identical values (20 kg total)', async () => {
    const laundryInput: Scope3EntryCreateInput = {
      property_id: 'prop-hotel-a',
      category: 'laundry',
      period: '2026-10-01',
      linen_weight_kg: 10,
      vendor_name: 'Southern Linen Care',
      recorded_by: 'Rep A',
    };

    const serverByOpKey = new Map<string, Scope3Entry>();
    const serverRows: Scope3Entry[] = [];
    const seenOpIds: string[] = [];

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as Scope3EntryCreateInput;
      const opId = body.operation_id || '';
      seenOpIds.push(opId);
      const dedupKey = `${body.property_id}::${opId}`;
      let entry = serverByOpKey.get(dedupKey);
      if (!entry) {
        entry = {
          id: `srv-laundry-${serverRows.length + 1}`,
          property_id: body.property_id,
          operation_id: opId,
          category: 'laundry',
          period: body.period,
          quantity: body.linen_weight_kg || 0,
          unit: 'kg',
          display_label: 'Outsourced Laundry',
          sub_label: body.vendor_name || '',
          vendor_name: body.vendor_name || '',
          recorded_by: body.recorded_by || 'Rep A',
          created_at: `2026-10-21T10:0${serverRows.length}:00.000Z`,
          sync_status: 'synced',
        };
        serverByOpKey.set(dedupKey, entry);
        serverRows.push(entry);
      }
      return jsonResponse(201, entry);
    }) as typeof fetch;

    const first = await createScope3Entry({
      input: laundryInput,
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: true,
    });
    const second = await createScope3Entry({
      input: laundryInput,
      foodCategories: STARTER_FOOD_CATEGORIES,
      isOnline: true,
    });

    assert.equal(seenOpIds.length, 2);
    assert.notEqual(seenOpIds[0], seenOpIds[1]);
    assert.notEqual(first.id, second.id);
    assert.equal(serverRows.length, 2);
    assert.equal(
      serverRows.reduce((sum, r) => sum + r.quantity, 0),
      20,
    );

    const localRows = readScope3Store().byProperty['prop-hotel-a'] ?? [];
    assert.equal(localRows.length, 2);
    assert.equal(
      localRows.reduce((sum, r) => sum + r.quantity, 0),
      20,
    );

    const ledgerRows = getLedgerEntries();
    assert.equal(ledgerRows.length, 2);
    assert.equal(
      ledgerRows.reduce((sum, r) => sum + (r.numericValue || 0), 0),
      20,
    );
  });
});
