import React, { useState, useCallback } from 'react';
import {
  Camera,
  ClipboardEdit,
  FileSpreadsheet,
  History,
} from 'lucide-react';
import { Header } from './components/Header';
import { BillCapture } from './components/BillCapture';
import { OCRReviewCard } from './components/OCRReviewCard';
import { QueueDrawer } from './components/QueueDrawer';
import { ManualEntryForm } from './components/ManualEntryForm';
import { ExcelImport } from './components/ExcelImport';
import { LedgerHistory } from './components/LedgerHistory';
import { ConfirmedResultCard } from './components/ConfirmedResultCard';
import {
  DraftExtractionResult,
  HumanConfirmationResponse,
  QueuedBill,
} from './types/ocr';
import {
  buildOcrLedgerEntry,
  ledgerRepository,
} from './services/ledgerStore';
import { useConnectivity } from './hooks/useConnectivity';
import { usePortalSync } from './hooks/usePortalSync';

type ActiveTab = 'ocr' | 'manual' | 'excel' | 'ledger';

interface NavTabConfig {
  id: ActiveTab;
  label: string;
  icon: React.ElementType;
}

const NAV_TABS: readonly NavTabConfig[] = [
  { id: 'ocr', label: 'Bill Scan & Upload', icon: Camera },
  { id: 'manual', label: 'Manual & Scope 3 Entry', icon: ClipboardEdit },
  { id: 'excel', label: 'Excel Workbook Import', icon: FileSpreadsheet },
  { id: 'ledger', label: 'Confirmed Ledger History', icon: History },
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ocr');
  const [queueDrawerOpen, setQueueDrawerOpen] = useState<boolean>(false);
  const [activeDraft, setActiveDraft] = useState<DraftExtractionResult | null>(null);
  const [activePreviewUrl, setActivePreviewUrl] = useState<string>('');
  const [confirmedResult, setConfirmedResult] = useState<HumanConfirmationResponse | null>(null);

  const { isOnline, markExtractionStart, markExtractionEnd } = useConnectivity();

  const handleAutoOpenDraft = useCallback(
    (bill: QueuedBill, draft: DraftExtractionResult) => {
      if (!activeDraft && !confirmedResult) {
        setActiveDraft(draft);
        setActivePreviewUrl(bill.previewUrl || '');
        setActiveTab('ocr');
      }
    },
    [activeDraft, confirmedResult],
  );

  const { queue, ledgerEntries, isSyncing, handleSync } = usePortalSync({
    isOnline,
    onAutoOpenDraft: handleAutoOpenDraft,
  });

  const handleDraftReady = (draft: DraftExtractionResult, preview: string) => {
    setActiveDraft(draft);
    setActivePreviewUrl(preview);
    setConfirmedResult(null);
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
      ledgerRepository.add(ledgerEntry);
    }
    setConfirmedResult(response);
    setActiveDraft(null);
  };

  const startNewCapture = () => {
    setActiveDraft(null);
    setActivePreviewUrl('');
    setConfirmedResult(null);
  };

  return (
    <div className="min-h-screen bg-brand-midnight text-brand-white flex flex-col font-sans">
      {/* Top Application Header */}
      <Header
        isOnline={isOnline}
        queue={queue}
        onOpenQueue={() => setQueueDrawerOpen(true)}
        onSync={handleSync}
        isSyncing={isSyncing}
      />

      {/* Sleek Navigation Bar */}
      <nav className="bg-brand-forest-deep/80 border-b border-brand-teal-mountain/40 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto flex items-center gap-2 overflow-x-auto py-2.5 no-scrollbar">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const badge = tab.id === 'ledger' ? ledgerEntries.length : undefined;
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
                {badge !== undefined && badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      isActive
                        ? 'bg-brand-midnight text-brand-emerald-electric'
                        : 'bg-brand-teal-atmospheric text-brand-emerald-mint'
                    }`}
                  >
                    {badge}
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
            {activeDraft ? (
              <div className="space-y-4 animate-in fade-in duration-300">
                <button
                  onClick={startNewCapture}
                  className="text-xs text-brand-seaglass/70 hover:text-brand-white flex items-center gap-1 transition-colors"
                >
                  ← Back to Capture
                </button>
                <OCRReviewCard
                  draft={activeDraft}
                  previewUrl={activePreviewUrl}
                  onConfirmed={handleConfirmed}
                  onCancel={startNewCapture}
                />
              </div>
            ) : confirmedResult ? (
              <ConfirmedResultCard
                confirmedResult={confirmedResult}
                onCaptureAnother={startNewCapture}
                onViewLedger={() => setActiveTab('ledger')}
              />
            ) : (
              <div className="animate-in fade-in duration-200">
                <BillCapture
                  isOnline={isOnline}
                  onDraftReady={handleDraftReady}
                  onQueued={() => setQueueDrawerOpen(true)}
                  onExtractionStart={markExtractionStart}
                  onExtractionEnd={markExtractionEnd}
                />
              </div>
            )}
          </>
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
      />
    </div>
  );
};
