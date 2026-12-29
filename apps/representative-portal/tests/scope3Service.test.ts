import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseReceiptDraftToScope3Suggestions,
  saveScope3Batch,
  scanScope3Receipt,
} from '../src/services/scope3ReceiptOcr';
import { getLedgerEntries, clearLedgerEntries } from '../src/services/ledgerStore';
import { DraftExtractionResult } from '../src/types/ocr';
import {
  Scope3EntryCreateInput,
  Scope3EvidenceAttachment,
  STARTER_FOOD_CATEGORIES,
} from '../src/types/scope3';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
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
    this.map.set(key, String(value));
  }
}

const originalFetch = globalThis.fetch;
const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;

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
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    clearLedgerEntries();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalLocalStorage !== undefined) {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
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
    assert.ok(result.savedEntries.every((e) => e.sync_status === 'queued_offline'));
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
