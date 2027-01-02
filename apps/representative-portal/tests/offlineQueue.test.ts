import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createOfflineQueueEngine,
  createQueueRetryScheduler,
  evaluateLeaseClaim,
  getNextAutoRetryDelayMs,
  hasActiveLease,
  isEligibleForAutoSync,
  isLeaseExpired,
  LeaseClaimParams,
  normalizeQueuedBill,
  QueueStorageAdapter,
} from '../src/services/offlineQueue';
import {
  completeActiveDraft,
  createInitialReviewWorkflowState,
  enqueueSyncedDraft,
  openNextBacklogDraft,
} from '../src/components/ocr/reviewBacklogState';
import {
  createInitialOcrReviewState,
  ocrReviewReducer,
  resolveEffectiveReviewState,
} from '../src/components/ocr/ocrReviewState';
import { DraftExtractionResult, QueuedBill } from '../src/types/ocr';

/** Shared atomic in-memory storage adapter simulating IndexedDB across multiple browser tabs. */
class SharedMemoryQueueStorage implements QueueStorageAdapter {
  private readonly records = new Map<string, QueuedBill>();

  async get(id: string): Promise<QueuedBill | undefined> {
    const item = this.records.get(id);
    return item ? { ...item } : undefined;
  }

  async getAll(): Promise<QueuedBill[]> {
    return Array.from(this.records.values()).map((item) => ({ ...item }));
  }

  async put(item: QueuedBill): Promise<void> {
    this.records.set(item.id, { ...item });
  }

  async delete(id: string): Promise<void> {
    this.records.delete(id);
  }

  async claimLease(id: string, params: LeaseClaimParams): Promise<QueuedBill | null> {
    // Synchronous check-and-set mirrors IndexedDB's single atomic readwrite transaction
    const current = this.records.get(id);
    const claimed = evaluateLeaseClaim(current, params);
    if (!claimed) return null;
    this.records.set(id, { ...claimed });
    return { ...claimed };
  }

  async completeLease(
    id: string,
    leaseToken: string,
    updater: (current: QueuedBill) => QueuedBill,
  ): Promise<QueuedBill | null> {
    const current = this.records.get(id);
    if (!current || current.leaseToken !== leaseToken) {
      return null;
    }
    const next = updater({ ...current });
    this.records.set(id, { ...next });
    return { ...next };
  }
}

function makeDraft(documentId: string, unitsVal: string): DraftExtractionResult {
  return {
    document_id: documentId,
    status: 'pending_review',
    document_type: 'electricity_bill',
    overall_confidence: 0.78,
    requires_human_confirmation: true,
    low_confidence_fields: ['units_kwh'],
    created_at: '2026-12-27T10:00:00.000Z',
    fields: {
      units_kwh: {
        field_name: 'units_kwh',
        raw_text: unitsVal,
        normalized_value: unitsVal,
        unit: 'kWh',
        confidence: 0.65,
        is_low_confidence: true,
        needs_review: true,
        is_handwritten: true,
        engine: 'trocr',
      },
    },
  };
}

function makeFakeBlob(text: string): Blob {
  return new Blob([text], { type: 'image/jpeg' });
}

describe('offlineQueue — atomic expiring leases, idempotency, review backlog, startup recovery & nextRetryAt timers', () => {
  it('1a. recovers crashed/reloaded items stuck in syncing with expired or missing lease (auto + manual retry)', async () => {
    let nowMs = Date.parse('2026-12-27T10:00:00.000Z');
    const storage = new SharedMemoryQueueStorage();

    // Seed an item left in `syncing` whose lease expired 5 minutes ago (tab crashed mid-upload)
    const crashedExpired: QueuedBill = {
      id: 'bill_crashed_expired',
      idempotencyKey: 'idem_crashed_stable_1',
      blob: makeFakeBlob('img-1'),
      fileName: 'crashed_bill.jpg',
      fileSize: 5,
      documentType: 'electricity_bill',
      capturedAt: '2026-12-27T09:50:00.000Z',
      status: 'syncing',
      retryCount: 0,
      maxRetries: 3,
      leaseOwner: 'dead_tab_1',
      leaseToken: 'lease_old_1',
      leaseExpiresAt: '2026-12-27T09:55:00.000Z',
    };

    // Seed a legacy `syncing` item with NO lease metadata at all
    const crashedMissingLease: QueuedBill = {
      id: 'bill_missing_lease',
      idempotencyKey: 'idem_crashed_stable_2',
      blob: makeFakeBlob('img-2'),
      fileName: 'legacy_syncing.jpg',
      fileSize: 5,
      documentType: 'water_bill',
      capturedAt: '2026-12-27T09:51:00.000Z',
      status: 'syncing',
      retryCount: 0,
      maxRetries: 3,
    };

    // Seed a third item with a genuinely LIVE unexpired lease owned by another active tab
    const liveOtherTab: QueuedBill = {
      id: 'bill_live_other_tab',
      idempotencyKey: 'idem_live_3',
      blob: makeFakeBlob('img-3'),
      fileName: 'live_bill.jpg',
      fileSize: 5,
      documentType: 'electricity_bill',
      capturedAt: '2026-12-27T09:59:00.000Z',
      status: 'syncing',
      retryCount: 0,
      maxRetries: 3,
      leaseOwner: 'active_tab_2',
      leaseToken: 'lease_live_3',
      leaseExpiresAt: '2026-12-27T10:05:00.000Z',
    };

    await storage.put(crashedExpired);
    await storage.put(crashedMissingLease);
    await storage.put(liveOtherTab);

    assert.equal(isLeaseExpired(crashedExpired, nowMs), true);
    assert.equal(isLeaseExpired(crashedMissingLease, nowMs), true);
    assert.equal(hasActiveLease(liveOtherTab, nowMs), true);
    assert.equal(isEligibleForAutoSync(crashedExpired, nowMs), true);
    assert.equal(isEligibleForAutoSync(liveOtherTab, nowMs), false);
    assert.equal(normalizeQueuedBill(crashedExpired, nowMs).status, 'queued');

    const extractedIds: string[] = [];
    const engine = createOfflineQueueEngine({
      storage,
      nowFn: () => nowMs,
      leaseOwner: 'recovered_tab',
      requestBgSyncFn: async () => false,
      extractBillFn: async (_file, _type, fileName) => {
        extractedIds.push(fileName);
        return makeDraft(`doc_${fileName}`, '450');
      },
    });

    // Manual retry MUST refuse a genuinely live unexpired lease owned by another tab
    const liveManualResult = await engine.retryQueuedBill('bill_live_other_tab');
    assert.equal(liveManualResult, false);
    assert.deepEqual(extractedIds, []);

    // Manual retry MUST recover an expired-lease item
    const recoveredManual = await engine.retryQueuedBill('bill_crashed_expired');
    assert.equal(recoveredManual, true);
    assert.deepEqual(extractedIds, ['crashed_bill.jpg']);
    assert.equal((await storage.get('bill_crashed_expired'))?.status, 'synced');

    // Automatic syncQueue MUST recover the remaining expired/missing-lease item and skip the live one
    const batchRes = await engine.syncQueue();
    assert.equal(batchRes.synced, 1);
    assert.equal(batchRes.failed, 0);
    assert.deepEqual(extractedIds, ['crashed_bill.jpg', 'legacy_syncing.jpg']);
    assert.equal((await storage.get('bill_missing_lease'))?.status, 'synced');
    assert.equal((await storage.get('bill_live_other_tab'))?.status, 'syncing');

    // Advance clock past liveOtherTab's lease expiry -> now auto-recovery succeeds!
    nowMs = Date.parse('2026-12-27T10:06:00.000Z');
    const afterExpiryRes = await engine.syncQueue();
    assert.equal(afterExpiryRes.synced, 1);
    assert.equal((await storage.get('bill_live_other_tab'))?.status, 'synced');
  });

  it('1b. two tabs waking up concurrently only claim the lease once and fence stale completions', async () => {
    let nowMs = Date.parse('2026-12-27T10:00:00.000Z');
    const storage = new SharedMemoryQueueStorage();

    let resolveTabA!: (draft: DraftExtractionResult) => void;
    let tabACalls = 0;
    let tabBCalls = 0;

    const tabA = createOfflineQueueEngine({
      storage,
      nowFn: () => nowMs,
      leaseOwner: 'tab-A',
      leaseDurationMs: 10_000,
      requestBgSyncFn: async () => false,
      extractBillFn: () => {
        tabACalls += 1;
        return new Promise<DraftExtractionResult>((resolve) => {
          resolveTabA = resolve;
        });
      },
    });

    const tabB = createOfflineQueueEngine({
      storage,
      nowFn: () => nowMs,
      leaseOwner: 'tab-B',
      leaseDurationMs: 10_000,
      requestBgSyncFn: async () => false,
      extractBillFn: async () => {
        tabBCalls += 1;
        return makeDraft('doc_from_tab_b', '999');
      },
    });

    const bill = await tabA.enqueueBill(makeFakeBlob('shared-bill'), 'shared.jpg', 'electricity_bill');

    // Both tabs wake up simultaneously on the same SW sync message
    const tabAPromise = tabA.syncQueue();
    const tabBRes = await tabB.syncQueue();

    // Tab A owns the atomic lease; Tab B skipped cleanly without firing a duplicate request
    assert.equal(tabACalls, 1);
    assert.equal(tabBCalls, 0);
    assert.equal(tabBRes.synced, 0);
    assert.equal((await storage.get(bill.id))?.leaseOwner, 'tab-A');

    // Now simulate Tab A stalling past lease expiry -> Tab B takes over and finishes cleanly
    nowMs += 15_000;
    const tabBTakeoverRes = await tabB.syncQueue();
    assert.equal(tabBCalls, 1);
    assert.equal(tabBTakeoverRes.synced, 1);
    assert.equal((await storage.get(bill.id))?.status, 'synced');
    assert.equal((await storage.get(bill.id))?.extractedDraft?.document_id, 'doc_from_tab_b');

    // Tab A's stale in-flight request finally resolves with an old leaseToken -> fenced off!
    resolveTabA(makeDraft('doc_stale_from_tab_a', '111'));
    const tabARes = await tabAPromise;
    assert.equal(tabARes.synced, 0);
    assert.equal(tabARes.skipped, 1);
    // Stored record still holds Tab B's authoritative draft
    assert.equal((await storage.get(bill.id))?.extractedDraft?.document_id, 'doc_from_tab_b');
  });

  it('1c. preserves one stable idempotencyKey generated at enqueue time across all retry attempts', async () => {
    let nowMs = Date.parse('2026-12-27T10:00:00.000Z');
    const storage = new SharedMemoryQueueStorage();
    const seenKeys: Array<string | undefined> = [];
    let attempt = 0;

    const engine = createOfflineQueueEngine({
      storage,
      nowFn: () => nowMs,
      baseBackoffMs: 2_000,
      requestBgSyncFn: async () => false,
      extractBillFn: async (_file, _type, _name, options) => {
        attempt += 1;
        seenKeys.push(options?.idempotencyKey);
        if (attempt < 3) {
          throw new Error(`Transient error #${attempt}`);
        }
        return makeDraft('doc_idem_ok', '320');
      },
    });

    const bill = await engine.enqueueBill(makeFakeBlob('bill-idem'), 'idem.jpg', 'electricity_bill');
    assert.ok(bill.idempotencyKey && bill.idempotencyKey.startsWith('idem_'));

    // Attempt 1 -> fails, sets nextRetryAt (+2s)
    const r1 = await engine.syncQueue();
    assert.equal(r1.failed, 1);

    // Attempt 2 after backoff -> fails again
    nowMs += 3_000;
    const r2 = await engine.syncQueue();
    assert.equal(r2.failed, 1);

    // Attempt 3 via manual retry -> succeeds
    const r3 = await engine.retryQueuedBill(bill.id);
    assert.equal(r3, true);

    assert.equal(seenKeys.length, 3);
    assert.equal(seenKeys[0], bill.idempotencyKey);
    assert.equal(seenKeys[1], bill.idempotencyKey);
    assert.equal(seenKeys[2], bill.idempotencyKey);
  });

  it('2. preserves activeDraft when two queued uploads succeed and queues the second in review backlog with clean doc reset', async () => {
    const storage = new SharedMemoryQueueStorage();
    let idx = 0;
    const drafts = [makeDraft('doc_first_111', '1110'), makeDraft('doc_second_222', '2220')];

    const engine = createOfflineQueueEngine({
      storage,
      requestBgSyncFn: async () => false,
      extractBillFn: async () => drafts[idx++],
    });

    await engine.enqueueBill(makeFakeBlob('b1'), 'bill_one.jpg', 'electricity_bill');
    await engine.enqueueBill(makeFakeBlob('b2'), 'bill_two.jpg', 'electricity_bill');

    // Simulate App functional state updater: no stale activeDraft closure across batch callbacks
    let workflow = createInitialReviewWorkflowState();
    const res = await engine.syncQueue((bill, draft) => {
      workflow = enqueueSyncedDraft(workflow, {
        draft,
        previewUrl: bill.previewUrl || '',
        fileName: bill.fileName,
        queuedBillId: bill.id,
        receivedAt: '2026-12-27T10:00:00.000Z',
      });
    });

    assert.equal(res.synced, 2);
    // First bill stays activeDraft (NOT overwritten by second!); second is queued in reviewBacklog
    assert.equal(workflow.activeDraft?.document_id, 'doc_first_111');
    assert.equal(workflow.reviewBacklog.length, 1);
    assert.equal(workflow.reviewBacklog[0].draft.document_id, 'doc_second_222');

    // Duplicate callback for already-active or already-backlogged document is deduplicated
    workflow = enqueueSyncedDraft(workflow, {
      draft: drafts[0],
      previewUrl: '',
      fileName: 'bill_one.jpg',
      receivedAt: '2026-12-27T10:00:01.000Z',
    });
    workflow = enqueueSyncedDraft(workflow, {
      draft: drafts[1],
      previewUrl: '',
      fileName: 'bill_two.jpg',
      receivedAt: '2026-12-27T10:00:01.000Z',
    });
    assert.equal(workflow.reviewBacklog.length, 1);

    // Edit and attest Bill 1 inside OCRReviewCard state, then confirm & switch to Bill 2 from backlog
    let cardStateDoc1 = createInitialOcrReviewState(workflow.activeDraft!, 'auth_rep_1');
    cardStateDoc1 = ocrReviewReducer(cardStateDoc1, {
      type: 'EDIT_FIELD',
      fieldName: 'units_kwh',
      newValue: '1199',
      draft: workflow.activeDraft!,
    });
    cardStateDoc1 = ocrReviewReducer(cardStateDoc1, {
      type: 'SET_ATTESTATION',
      checked: true,
      draft: workflow.activeDraft!,
    });
    assert.equal(cardStateDoc1.attestationChecked, true);

    workflow = completeActiveDraft(workflow, {
      document_id: 'doc_first_111',
      status: 'confirmed',
      is_verified: true,
      verified_fields: { units_kwh: '1199' },
      confirmed_by: 'auth_rep_1',
      confirmed_at: '2026-12-27T10:05:00.000Z',
      message: 'Confirmed',
    });
    assert.equal(workflow.activeDraft, null);
    assert.equal(workflow.reviewBacklog.length, 1);

    // Switch to next backlog item -> Bill 2 becomes activeDraft with clean document-specific OCRReviewCard state
    workflow = openNextBacklogDraft(workflow);
    assert.equal(workflow.activeDraft?.document_id, 'doc_second_222');
    assert.equal(workflow.reviewBacklog.length, 0);

    const cardStateDoc2 = resolveEffectiveReviewState(
      cardStateDoc1,
      workflow.activeDraft!,
      'auth_rep_1',
    );
    assert.equal(cardStateDoc2.documentId, 'doc_second_222');
    assert.equal(cardStateDoc2.fieldValues.units_kwh.value, '2220');
    assert.equal(cardStateDoc2.fieldValues.units_kwh.isVerified, false);
    assert.equal(cardStateDoc2.attestationChecked, false);
  });

  it('3a. startup recovery immediately triggers sync for missed wake-ups and expired leases when online', async () => {
    const nowMs = Date.parse('2026-12-27T10:00:00.000Z');
    const storage = new SharedMemoryQueueStorage();

    // Persisted queue loaded on startup after the app was closed during an SW sync event
    await storage.put({
      id: 'bill_missed_wakeup',
      idempotencyKey: 'idem_missed_1',
      blob: makeFakeBlob('missed'),
      fileName: 'missed_wakeup.jpg',
      fileSize: 6,
      documentType: 'water_bill',
      capturedAt: '2026-12-27T09:00:00.000Z',
      status: 'queued',
      retryCount: 0,
      maxRetries: 3,
    });

    const engine = createOfflineQueueEngine({
      storage,
      nowFn: () => nowMs,
      requestBgSyncFn: async () => false,
      extractBillFn: async () => makeDraft('doc_recovered_on_startup', '28'),
    });

    const startupQueue = await engine.getQueuedBills();
    assert.equal(getNextAutoRetryDelayMs(startupQueue, nowMs), 0);

    let triggerCount = 0;
    const scheduler = createQueueRetryScheduler({
      nowFn: () => nowMs,
      onTriggerSync: () => {
        triggerCount += 1;
      },
    });

    // Offline on startup -> does NOT trigger
    assert.equal(scheduler.evaluate(startupQueue, false, false), null);
    assert.equal(triggerCount, 0);

    // Online on startup -> triggers immediately (delay 0) without waiting for an `online` event
    assert.equal(scheduler.evaluate(startupQueue, true, false), 0);
    assert.equal(triggerCount, 1);

    const res = await engine.syncQueue();
    assert.equal(res.synced, 1);
    assert.equal((await storage.get('bill_missed_wakeup'))?.status, 'synced');
    scheduler.cancel();
  });

  it('3b. schedules nextRetryAt timer and retries automatically without another online event', async () => {
    const storage = new SharedMemoryQueueStorage();
    let attempts = 0;

    const engine = createOfflineQueueEngine({
      storage,
      baseBackoffMs: 40, // Fast deterministic backoff for real timer verification
      requestBgSyncFn: async () => false,
      extractBillFn: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Temporary 503 outage');
        }
        return makeDraft('doc_timer_retry_ok', '777');
      },
    });

    const bill = await engine.enqueueBill(makeFakeBlob('timer-bill'), 'timer.jpg', 'electricity_bill');

    // First attempt fails -> status='failed' with nextRetryAt ~40ms in the future
    const first = await engine.syncQueue();
    assert.equal(first.failed, 1);
    const failedQueue = await engine.getQueuedBills();
    assert.equal(failedQueue[0].status, 'failed');
    assert.ok(failedQueue[0].nextRetryAt);

    // Schedule nextRetryAt timer — NO `online` event is dispatched!
    let autoRetryDone!: () => void;
    const retryFinishedPromise = new Promise<void>((resolve) => {
      autoRetryDone = resolve;
    });

    const scheduler = createQueueRetryScheduler({
      onTriggerSync: () => {
        void engine.syncQueue().then(() => autoRetryDone());
      },
    });

    const scheduledDelay = scheduler.evaluate(failedQueue, true, false);
    assert.ok(scheduledDelay !== null && scheduledDelay > 0 && scheduledDelay <= 100);

    await retryFinishedPromise;
    scheduler.cancel();

    assert.equal(attempts, 2);
    const finalBill = await storage.get(bill.id);
    assert.equal(finalBill?.status, 'synced');
    assert.equal(finalBill?.extractedDraft?.document_id, 'doc_timer_retry_ok');
  });
});
