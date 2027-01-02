import React, { useState } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  RotateCw,
  Trash2,
  FileText,
  X,
  HardDriveDownload,
  Loader2,
  ExternalLink,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { QueuedBill, DraftExtractionResult } from '../types/ocr';
import {
  clearSyncedBills,
  hasActiveLease,
  hasExhaustedRetries,
  isPendingOrFailed,
  MAX_SYNC_RETRIES,
  removeQueuedBill,
  retryQueuedBill,
  syncQueue,
} from '../services/offlineQueue';
import { isBackgroundSyncSupported } from '../services/swRegistration';

interface QueueDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  queue: QueuedBill[];
  isOnline: boolean;
  onSelectDraft: (draft: DraftExtractionResult, previewUrl: string) => void;
  onBillSynced?: (bill: QueuedBill, draft: DraftExtractionResult) => void;
}

export const QueueDrawer: React.FC<QueueDrawerProps> = ({
  isOpen,
  onClose,
  queue,
  isOnline,
  onSelectDraft,
  onBillSynced,
}) => {
  const [syncing, setSyncing] = useState<boolean>(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const bgSyncAvailable = isBackgroundSyncSupported();
  const pendingCount = queue.filter((b) => isPendingOrFailed(b)).length;
  const syncedCount = queue.filter((b) => b.status === 'synced').length;

  const handleManualSync = async () => {
    if (!isOnline) {
      setSyncMsg('Cannot sync while offline. Reconnect to flush queued bills.');
      return;
    }

    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await syncQueue(onBillSynced, { forceRetryExhausted: true });
      setSyncMsg(
        `Sync complete: ${res.synced} synced${res.failed > 0 ? `, ${res.failed} failed` : ''}.`,
      );
    } catch (err: unknown) {
      setSyncMsg(err instanceof Error ? err.message : 'Sync failed.');
    }
    setSyncing(false);
  };

  const handleRetrySingle = async (item: QueuedBill) => {
    if (!isOnline) {
      setSyncMsg('Reconnect to the internet to retry this bill.');
      return;
    }
    setRetryingId(item.id);
    setSyncMsg(null);
    try {
      const ok = await retryQueuedBill(item.id, onBillSynced);
      setSyncMsg(
        ok
          ? `"${item.fileName}" synced successfully.`
          : `Retry failed for "${item.fileName}". Check connection and try again.`,
      );
    } catch (err: unknown) {
      setSyncMsg(err instanceof Error ? err.message : 'Retry failed.');
    }
    setRetryingId(null);
  };

  const handleClearSynced = async () => {
    const removed = await clearSyncedBills();
    if (removed > 0) {
      setSyncMsg(`Cleared ${removed} synced item${removed === 1 ? '' : 's'} from queue.`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm transition-opacity"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-brand-forest-deep border-l border-brand-teal-mountain/60 h-full flex flex-col shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="p-5 border-b border-brand-teal-mountain/40 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDriveDownload className="w-5 h-5 text-brand-emerald-fresh" />
            <div>
              <h3 className="text-base font-bold text-brand-white">Offline Capture Queue</h3>
              <p className="text-xs text-brand-seaglass/60">
                {pendingCount} pending • {syncedCount} synced on this device
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-brand-seaglass/70 hover:text-brand-white hover:bg-brand-forest-shadow transition-colors"
            aria-label="Close queue drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sync Action Banner */}
        <div className="p-4 bg-brand-forest-shadow/60 border-b border-brand-teal-mountain/30 flex items-center justify-between gap-3">
          <div className="text-xs">
            <span className="text-brand-white font-medium block">
              {bgSyncAvailable ? 'Background Sync Active' : 'Auto-Sync on Reconnect'}
            </span>
            <span className="text-brand-seaglass/70 text-[11px] flex items-center gap-1 mt-0.5">
              {isOnline ? (
                'Online: Ready to upload queued bills'
              ) : (
                <>
                  <WifiOff className="w-3 h-3 text-brand-gold-sunset" />
                  <span>Offline: Saved safely until reconnected</span>
                </>
              )}
            </span>
          </div>

          <button
            type="button"
            onClick={handleManualSync}
            disabled={!isOnline || syncing || pendingCount === 0}
            title={!isOnline ? 'Connect to the internet to sync' : 'Flush all queued items now'}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold hover:bg-brand-emerald-fresh transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-glow-emerald/40"
          >
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCw className="w-3.5 h-3.5" />
            )}
            <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
        </div>

        {syncMsg && (
          <div className="mx-4 mt-3 p-2.5 rounded-lg bg-brand-teal-atmospheric/60 border border-brand-teal-mountain text-xs text-brand-emerald-mint">
            {syncMsg}
          </div>
        )}

        {syncedCount > 0 && (
          <div className="px-4 pt-3 flex justify-end">
            <button
              type="button"
              onClick={handleClearSynced}
              className="text-[11px] text-brand-seaglass/70 hover:text-brand-white underline underline-offset-2"
            >
              Clear {syncedCount} synced item{syncedCount === 1 ? '' : 's'}
            </button>
          </div>
        )}

        {/* Queue List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {queue.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-brand-seaglass/60">
              <FileText className="w-12 h-12 text-brand-teal-mountain mb-2" />
              <p className="text-sm font-medium text-brand-white">Queue is empty</p>
              <p className="text-xs mt-1 max-w-xs">
                Captured bills are stored here automatically when offline and synced as soon as connectivity returns.
              </p>
            </div>
          ) : (
            queue.map((item) => {
              const exhausted = hasExhaustedRetries(item);
              const maxRetries = item.maxRetries ?? MAX_SYNC_RETRIES;
              const retries = item.retryCount ?? 0;
              const errorText = item.lastError || item.error;
              const isItemRetrying = retryingId === item.id || hasActiveLease(item);

              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-xl border transition-all space-y-2 ${
                    exhausted
                      ? 'bg-brand-copper-warm/10 border-brand-gold-sunset/60'
                      : 'bg-brand-forest-shadow/70 border-brand-teal-mountain/50 hover:border-brand-teal-misty'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt="Bill thumbnail"
                          className="w-10 h-10 object-cover rounded-lg border border-brand-teal-mountain/40 flex-shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-brand-midnight flex items-center justify-center border border-brand-teal-mountain/40 flex-shrink-0">
                          <FileText className="w-5 h-5 text-brand-emerald-fresh" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-brand-white truncate max-w-[180px]">
                          {item.fileName}
                        </div>
                        <div className="text-[10px] text-brand-seaglass/60 capitalize mt-0.5">
                          {item.documentType.replace(/_/g, ' ')} • {(item.fileSize / 1024).toFixed(0)} KB
                        </div>
                      </div>
                    </div>

                    {/* Status Pill */}
                    <div className="flex-shrink-0">
                      {item.status === 'synced' && (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-brand-emerald-mint px-2 py-0.5 rounded-full bg-brand-emerald-fresh/15 border border-brand-emerald-fresh/30">
                          <CheckCircle2 className="w-3 h-3 text-brand-emerald-electric" />
                          Synced
                        </span>
                      )}
                      {item.status === 'syncing' && (
                        <span className="flex items-center gap-1 text-[10px] text-brand-seaglass px-2 py-0.5 rounded-full bg-brand-teal-atmospheric animate-pulse">
                          <Loader2 className="w-3 h-3 animate-spin text-brand-emerald-electric" />
                          Syncing
                        </span>
                      )}
                      {(item.status === 'queued' || item.status === 'pending') && (
                        <span className="flex items-center gap-1 text-[10px] text-brand-gold-sunset px-2 py-0.5 rounded-full bg-brand-gold-sunset/15 border border-brand-gold-sunset/40">
                          <Clock className="w-3 h-3" />
                          Queued
                        </span>
                      )}
                      {item.status === 'failed' && (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-brand-gold-sunset px-2 py-0.5 rounded-full bg-brand-copper-warm/25 border border-brand-gold-sunset/60">
                          <AlertTriangle className="w-3 h-3" />
                          {exhausted ? `Failed (${retries}/${maxRetries})` : `Retry ${retries}/${maxRetries}`}
                        </span>
                      )}
                    </div>
                  </div>

                  {errorText && (
                    <p className="text-[11px] text-brand-gold-sunset bg-brand-copper-warm/15 border border-brand-copper-warm/30 p-1.5 rounded">
                      {errorText}
                      {exhausted && (
                        <span className="block text-[10px] text-brand-seaglass/80 mt-0.5">
                          Auto-retry paused after {maxRetries} attempts. Use Retry to try again manually.
                        </span>
                      )}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-brand-teal-mountain/20 text-[10px] text-brand-seaglass/60">
                    <span>Captured: {new Date(item.capturedAt).toLocaleTimeString()}</span>
                    <div className="flex items-center gap-2">
                      {isPendingOrFailed(item) && (
                        <button
                          type="button"
                          onClick={() => handleRetrySingle(item)}
                          disabled={!isOnline || syncing || isItemRetrying}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-teal-atmospheric/80 border border-brand-teal-mountain text-brand-emerald-mint font-semibold hover:border-brand-emerald-electric disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          title={!isOnline ? 'Reconnect to retry' : 'Retry upload now'}
                        >
                          <RefreshCw className={`w-3 h-3 ${isItemRetrying ? 'animate-spin' : ''}`} />
                          <span>Retry</span>
                        </button>
                      )}

                      {item.extractedDraft && (
                        <button
                          type="button"
                          onClick={() => {
                            if (item.extractedDraft) {
                              onSelectDraft(item.extractedDraft, item.previewUrl || '');
                              onClose();
                            }
                          }}
                          className="flex items-center gap-1 text-brand-emerald-mint hover:underline font-semibold"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Open Review
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => removeQueuedBill(item.id)}
                        disabled={isItemRetrying}
                        className="p-1 text-brand-seaglass/60 hover:text-brand-gold-sunset disabled:opacity-40 transition-colors"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
