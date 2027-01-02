import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Header } from './components/Header';
import { BillCapture } from './components/BillCapture';
import { OCRReviewCard } from './components/OCRReviewCard';
import { QueueDrawer } from './components/QueueDrawer';
import { ManualEntryForm } from './components/ManualEntryForm';
import { ExcelImport } from './components/ExcelImport';
import { LedgerHistory } from './components/LedgerHistory';
import { WaterMetersModule } from './components/WaterMetersModule';
import { Scope3CaptureModule } from './components/Scope3CaptureModule';
import { LpgCylinderModule } from './components/LpgCylinderModule';
import {
  DraftExtractionResult,
  HumanConfirmationResponse,
  QueuedBill,
} from './types/ocr';
import { checkBackendHealth } from './services/api';
import {
  createQueueRetryScheduler,
  subscribeToQueue,
  syncQueue,
} from './services/offlineQueue';
import { subscribeToServiceWorkerSync } from './services/swRegistration';
import {
  addLedgerEntry,
  buildOcrLedgerEntry,
  LedgerEntry,
  subscribeToLedger,
  syncOfflineManualEntries,
} from './services/ledgerStore';
import { syncPendingScope3Entries } from './services/scope3Service';
import {
  syncPendingLpgEntries,
  syncPendingTtvcImports,
} from './services/lpgTtvcService';
import {
  clearActiveReview,
  completeActiveDraft,
  createInitialReviewWorkflowState,
  dismissBacklogDraft,
  enqueueSyncedDraft,
  openDraftForReview,
  openNextBacklogDraft,
  ReviewWorkflowState,
} from './components/ocr/reviewBacklogState';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardEdit,
  Droplets,
  FileSpreadsheet,
  Flame,
  History,
  Inbox,
  Leaf,
  PlusCircle,
  X,
} from 'lucide-react';

type ActiveTab = 'ocr' | 'water' | 'scope3' | 'lpg' | 'manual' | 'excel' | 'ledger';

interface AppProps {
  authenticatedReviewerId?: string | null;
}

export const App: React.FC<AppProps> = ({ authenticatedReviewerId }) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ocr');
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [queue, setQueue] = useState<QueuedBill[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState<boolean>(false);
  const [reviewState, setReviewState] = useState<ReviewWorkflowState>(
    createInitialReviewWorkflowState,
  );
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const { activeDraft, activePreviewUrl, reviewBacklog, confirmedResult } = reviewState;

  /**
   * When OCR extraction is in progress, inference can take 30-90s on CPU.
   * Pausing health-check pings during that window prevents the status pill
   * from flickering to "Offline".
   */
  const isExtractingRef = useRef<boolean>(false);
  const isSyncingRef = useRef<boolean>(false);

  const handleSyncedBillDraft = useCallback(
    (bill: QueuedBill, draft: DraftExtractionResult) => {
      // Functional state update avoids stale closures and preserves any activeDraft under review
      setReviewState((prev) =>
        enqueueSyncedDraft(prev, {
          draft,
          previewUrl: bill.previewUrl || '',
          fileName: bill.fileName,
          queuedBillId: bill.id,
          receivedAt: new Date().toISOString(),
        }),
      );
    },
    [],
  );

  const handleSync = useCallback(
    async (forceRetryExhausted: boolean = true) => {
      if (!navigator.onLine && !isOnline) return;
      if (isSyncingRef.current) return;

      isSyncingRef.current = true;
      setIsSyncing(true);
      try {
        await syncQueue(handleSyncedBillDraft, { forceRetryExhausted });
        syncOfflineManualEntries();
        await syncPendingScope3Entries({ isOnline: true });
        await syncPendingLpgEntries({ isOnline: true });
        await syncPendingTtvcImports({ isOnline: true });
      } catch {
        // Errors are recorded per queued item in IndexedDB
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [isOnline, handleSyncedBillDraft],
  );

  const handleSyncRef = useRef(handleSync);
  handleSyncRef.current = handleSync;

  // Monitor Network Connectivity & Backend Liveness
  useEffect(() => {
    const updateOnlineStatus = async () => {
      if (isExtractingRef.current) return;

      if (!navigator.onLine) {
        setIsOnline(false);
        return;
      }
      const health = await checkBackendHealth();
      setIsOnline(health.online);
    };

    const handleOffline = () => setIsOnline(false);

    updateOnlineStatus();

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', handleOffline);

    const interval = setInterval(updateOnlineStatus, 20_000);

    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, []);

  // Subscribe to IndexedDB Queue updates (hydrates immediately on startup for missed wake-ups)
  useEffect(() => {
    const unsubscribe = subscribeToQueue((items) => {
      setQueue(items);
    });
    return unsubscribe;
  }, []);

  // Subscribe to Confirmed Ledger History
  useEffect(() => {
    const unsubscribe = subscribeToLedger((entries) => {
      setLedgerEntries(entries);
    });
    return unsubscribe;
  }, []);

  // Flush offline manual, Scope 3, LPG, and TTVC entries whenever connectivity returns
  useEffect(() => {
    if (isOnline) {
      syncOfflineManualEntries();
      void syncPendingScope3Entries({ isOnline: true });
      void syncPendingLpgEntries({ isOnline: true });
      void syncPendingTtvcImports({ isOnline: true });
    }
  }, [isOnline]);

  // Startup recovery + future `nextRetryAt` / lease-expiry timer scheduling (runs without needing a new `online` event)
  useEffect(() => {
    const scheduler = createQueueRetryScheduler({
      onTriggerSync: () => {
        void handleSyncRef.current(false);
      },
    });
    scheduler.evaluate(queue, isOnline, isSyncing);
    return () => {
      scheduler.cancel();
    };
  }, [queue, isOnline, isSyncing]);

  // Listen for Service Worker Background Sync wake-up messages
  useEffect(() => {
    const unsubscribe = subscribeToServiceWorkerSync(() => {
      if (navigator.onLine && !isSyncingRef.current) {
        void handleSyncRef.current(false);
      }
    });
    return unsubscribe;
  }, []);

  const handleDraftReady = (draft: DraftExtractionResult, preview: string) => {
    setReviewState((prev) => openDraftForReview(prev, draft, preview));
    setActiveTab('ocr');
  };

  const handleConfirmed = (response: HumanConfirmationResponse) => {
    if (activeDraft) {
      const ledgerEntry = buildOcrLedgerEntry({
        documentId: response.document_id,
        documentType: activeDraft.document_type,
        verifiedFields: response.verified_fields,
        confirmedBy: response.confirmed_by || 'Representative',
        confirmedAt: response.confirmed_at,
      });
      addLedgerEntry(ledgerEntry);
    }
    setReviewState((prev) => completeActiveDraft(prev, response));
  };

  const startNewCapture = () => {
    setReviewState((prev) => clearActiveReview(prev));
  };

  const handleOpenNextBacklog = () => {
    setReviewState((prev) => openNextBacklogDraft(prev));
    setActiveTab('ocr');
  };

  const handleDismissBacklog = (documentId: string) => {
    setReviewState((prev) => dismissBacklogDraft(prev, documentId));
  };

  const navTabs: { id: ActiveTab; label: string; icon: React.ElementType; badge?: number }[] = [
    {
      id: 'ocr',
      label: 'Bill Scan & OCR',
      icon: Camera,
      badge: reviewBacklog.length > 0 ? reviewBacklog.length : undefined,
    },
    { id: 'water', label: 'Water Meters', icon: Droplets },
    { id: 'scope3', label: 'Scope 3 Capture', icon: Leaf },
    { id: 'lpg', label: 'LPG Cylinders', icon: Flame },
    { id: 'manual', label: 'Manual & Scope 3 Entry', icon: ClipboardEdit },
    { id: 'excel', label: 'TTVC Excel Import', icon: FileSpreadsheet },
    { id: 'ledger', label: 'Confirmed Ledger History', icon: History, badge: ledgerEntries.length },
  ];

  return (
    <div className="min-h-screen bg-brand-midnight text-brand-white flex flex-col font-sans">
      {/* Top Application Header */}
      <Header
        isOnline={isOnline}
        queue={queue}
        onOpenQueue={() => setQueueDrawerOpen(true)}
        onSync={() => handleSync(true)}
        isSyncing={isSyncing}
      />

      {/* Sleek Navigation Bar */}
      <nav className="bg-brand-forest-deep/80 border-b border-brand-teal-mountain/40 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto flex items-center gap-2 overflow-x-auto py-2.5 no-scrollbar">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all ${
                  isActive
                    ? 'bg-brand-emerald-electric text-brand-midnight border-brand-emerald-electric shadow-glow-emerald/40'
                    : 'bg-brand-forest-shadow/60 text-brand-seaglass border-brand-teal-mountain/40 hover:border-brand-emerald-fresh/50 hover:text-brand-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      isActive
                        ? 'bg-brand-midnight text-brand-emerald-electric'
                        : 'bg-brand-teal-atmospheric text-brand-emerald-mint'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-8 space-y-8">
        {activeTab === 'ocr' && (
          <>
            {/* Synced Review Backlog Banner (surfaces additional synced drafts without replacing activeDraft) */}
            {reviewBacklog.length > 0 && (
              <div className="p-4 rounded-2xl bg-brand-forest-shadow/85 border border-brand-emerald-fresh/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-brand-emerald-mint">
                    <Inbox className="w-4 h-4 text-brand-emerald-electric" />
                    <span>
                      Review Backlog: {reviewBacklog.length} synced{' '}
                      {reviewBacklog.length === 1 ? 'bill' : 'bills'} ready for verification
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {reviewBacklog.map((item) => (
                      <span
                        key={item.draft.document_id}
                        className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-brand-midnight/80 border border-brand-teal-mountain/60 text-[11px] text-brand-seaglass"
                      >
                        <button
                          type="button"
                          onClick={() => handleDraftReady(item.draft, item.previewUrl)}
                          className="hover:text-brand-emerald-electric transition-colors font-medium"
                          title={`Open ${item.fileName || item.draft.document_id} for review`}
                        >
                          {item.fileName || item.draft.document_type.replace(/_/g, ' ')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissBacklog(item.draft.document_id)}
                          className="p-0.5 text-brand-seaglass/50 hover:text-brand-gold-sunset transition-colors"
                          aria-label={`Dismiss ${item.fileName || item.draft.document_id} from review backlog`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleOpenNextBacklog}
                  className="self-start sm:self-center inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold hover:bg-brand-emerald-fresh transition-colors whitespace-nowrap"
                >
                  <span>{activeDraft ? 'Switch to Next Bill' : 'Review Next Bill'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeDraft ? (
              <div className="space-y-4 animate-in fade-in duration-300">
                <button
                  onClick={startNewCapture}
                  className="text-xs text-brand-seaglass/70 hover:text-brand-white flex items-center gap-1 transition-colors"
                >
                  ← Back to Capture
                </button>
                <OCRReviewCard
                  key={activeDraft.document_id}
                  draft={activeDraft}
                  previewUrl={activePreviewUrl}
                  authenticatedReviewerId={authenticatedReviewerId}
                  onConfirmed={handleConfirmed}
                  onCancel={startNewCapture}
                />
              </div>
            ) : confirmedResult ? (
              <div className="max-w-2xl mx-auto bg-brand-forest-deep border border-brand-teal-mountain/60 rounded-2xl p-8 text-center space-y-6 shadow-2xl animate-in zoom-in-95 duration-300">
                <div className="w-16 h-16 rounded-full bg-brand-emerald-electric/20 border-2 border-brand-emerald-electric text-brand-emerald-electric flex items-center justify-center mx-auto shadow-glow-emerald">
                  <CheckCircle2 className="w-8 h-8" />
                </div>

                <div className="space-y-2">
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-brand-emerald-fresh/15 border border-brand-emerald-fresh/40 text-brand-emerald-mint uppercase tracking-wider">
                    Verified & Recorded
                  </span>
                  <h2 className="text-2xl font-bold text-brand-white">
                    Bill Confirmed & Saved
                  </h2>
                  <p className="text-xs text-brand-seaglass/70 max-w-md mx-auto">
                    Verified figures have been recorded in Confirmed Ledger History and prepared for sustainability reporting.
                  </p>
                </div>

                <div className="bg-brand-midnight/90 border border-brand-teal-mountain/50 rounded-xl p-4 text-left font-mono text-xs space-y-2">
                  <div className="flex justify-between text-brand-seaglass/50 text-[10px] pb-1 border-b border-brand-teal-mountain/30">
                    <span>VERIFIED FIELD</span>
                    <span>COMMITTED VALUE</span>
                  </div>
                  {Object.entries(confirmedResult.verified_fields).map(([k, v]) => (
                    <div key={k} className="flex justify-between items-center py-0.5">
                      <span className="text-brand-seaglass capitalize">{k.replace(/_/g, ' ')}:</span>
                      <span className="text-brand-emerald-mint font-bold">{String(v)}</span>
                    </div>
                  ))}
                  <div className="pt-2 border-t border-brand-teal-mountain/30 text-[10px] text-brand-seaglass/60 flex justify-between">
                    <span>Confirmed By: {confirmedResult.confirmed_by}</span>
                    <span>{new Date(confirmedResult.confirmed_at).toLocaleTimeString()}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  {reviewBacklog.length > 0 && (
                    <button
                      onClick={handleOpenNextBacklog}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>Review Next Synced Bill ({reviewBacklog.length})</span>
                    </button>
                  )}
                  <button
                    onClick={startNewCapture}
                    className={`inline-flex items-center gap-2 px-6 py-3 rounded-xl text-xs font-bold tracking-wide transition-all ${
                      reviewBacklog.length > 0
                        ? 'bg-brand-forest-shadow border border-brand-teal-mountain/60 text-brand-white hover:border-brand-emerald-fresh'
                        : 'bg-brand-emerald-electric text-brand-midnight hover:bg-brand-emerald-fresh shadow-glow-emerald'
                    }`}
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Capture Another Bill</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('ledger')}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-brand-forest-shadow border border-brand-teal-mountain/60 text-brand-white text-xs font-semibold hover:border-brand-emerald-fresh transition-all"
                  >
                    <History className="w-4 h-4 text-brand-emerald-mint" />
                    <span>View Ledger History</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="animate-in fade-in duration-200">
                <BillCapture
                  isOnline={isOnline}
                  onDraftReady={handleDraftReady}
                  onQueued={() => setQueueDrawerOpen(true)}
                  onExtractionStart={() => { isExtractingRef.current = true; }}
                  onExtractionEnd={() => { isExtractingRef.current = false; }}
                  onNavigateToScope3={() => setActiveTab('scope3')}
                />
              </div>
            )}
          </>
        )}

        {activeTab === 'water' && (
          <div className="animate-in fade-in duration-200">
            <WaterMetersModule isOnline={isOnline} />
          </div>
        )}

        {activeTab === 'scope3' && (
          <div className="animate-in fade-in duration-200">
            <Scope3CaptureModule isOnline={isOnline} />
          </div>
        )}

        {activeTab === 'lpg' && (
          <div className="animate-in fade-in duration-200">
            <LpgCylinderModule isOnline={isOnline} />
          </div>
        )}

        {activeTab === 'manual' && (
          <div className="animate-in fade-in duration-200">
            <ManualEntryForm isOnline={isOnline} />
          </div>
        )}

        {activeTab === 'excel' && (
          <div className="animate-in fade-in duration-200">
            <ExcelImport isOnline={isOnline} />
          </div>
        )}

        {activeTab === 'ledger' && (
          <div className="animate-in fade-in duration-200">
            <LedgerHistory entries={ledgerEntries} />
          </div>
        )}
      </main>

      {/* Slide-over Queue Drawer */}
      <QueueDrawer
        isOpen={queueDrawerOpen}
        onClose={() => setQueueDrawerOpen(false)}
        queue={queue}
        isOnline={isOnline}
        onSelectDraft={handleDraftReady}
        onBillSynced={handleSyncedBillDraft}
      />
    </div>
  );
};
