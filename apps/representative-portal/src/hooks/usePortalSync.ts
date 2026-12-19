import { useState, useEffect, useCallback } from 'react';
import { DraftExtractionResult, QueuedBill } from '../types/ocr';
import { offlineQueueRepository } from '../services/offlineQueue';
import { ledgerRepository, LedgerEntry } from '../services/ledgerStore';
import type { LedgerRepository, OfflineQueueRepository } from '../services/contracts';

interface UsePortalSyncOptions {
  isOnline: boolean;
  onAutoOpenDraft?: (bill: QueuedBill, draft: DraftExtractionResult) => void;
  queueRepo?: OfflineQueueRepository;
  ledgerRepo?: LedgerRepository;
}

/**
 * Subscribes to the IndexedDB offline capture queue and localStorage ledger,
 * and triggers background auto-sync whenever connectivity returns.
 */
export function usePortalSync({
  isOnline,
  onAutoOpenDraft,
  queueRepo = offlineQueueRepository,
  ledgerRepo = ledgerRepository,
}: UsePortalSyncOptions) {
  const [queue, setQueue] = useState<QueuedBill[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  useEffect(() => {
    return queueRepo.subscribe((items) => {
      setQueue(items);
    });
  }, [queueRepo]);

  useEffect(() => {
    return ledgerRepo.subscribe((entries) => {
      setLedgerEntries(entries);
    });
  }, [ledgerRepo]);

  const handleSync = useCallback(async () => {
    setIsSyncing(true);
    try {
      await queueRepo.sync((bill, draft) => {
        onAutoOpenDraft?.(bill, draft);
      });
      ledgerRepo.syncOfflineEntries();
    } catch {
      // Errors are surfaced per-item on the queue records
    }
    setIsSyncing(false);
  }, [queueRepo, ledgerRepo, onAutoOpenDraft]);

  useEffect(() => {
    if (isOnline) {
      ledgerRepo.syncOfflineEntries();
      const pending = queue.filter((b) => b.status === 'pending' || b.status === 'failed');
      if (pending.length > 0 && !isSyncing) {
        handleSync();
      }
    }
  }, [isOnline]);

  return {
    queue,
    ledgerEntries,
    isSyncing,
    handleSync,
  };
}
