import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { DEFAULT_PROPERTY_ID } from '../services/waterService';
import {
  createLpgEntry,
  fetchLpgEntries,
  syncPendingLpgEntries,
} from '../services/lpgTtvcService';
import { LpgEntry, LpgEntryCreateInput } from '../types/lpgTtvc';
import { LpgEntryForm } from './lpg/LpgEntryForm';
import { LpgHistoryPanel } from './lpg/LpgHistoryPanel';

interface LpgCylinderModuleProps {
  isOnline: boolean;
  propertyId?: string;
}

export const LpgCylinderModule: React.FC<LpgCylinderModuleProps> = ({
  isOnline,
  propertyId = DEFAULT_PROPERTY_ID,
}) => {
  const [entries, setEntries] = useState<LpgEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSyncingPending, setIsSyncingPending] = useState<boolean>(false);

  const pendingCount = useMemo(
    () =>
      entries.filter((e) => e.sync_status === 'pending' || e.sync_status === 'queued_offline')
        .length,
    [entries],
  );

  const loadData = useCallback(async () => {
    setLoadError(null);
    try {
      const { entries: loaded } = await fetchLpgEntries(propertyId, isOnline);
      setEntries(loaded);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load LPG cylinder history.',
      );
    }
  }, [propertyId, isOnline]);

  const handleSyncPending = useCallback(async () => {
    if (!isOnline) return;
    setIsSyncingPending(true);
    setSyncError(null);
    try {
      const result = await syncPendingLpgEntries({ propertyId, isOnline });
      if (result.failed > 0 && result.errors.length > 0) {
        setSyncError(
          `Could not sync ${result.failed} queued LPG ${result.failed === 1 ? 'entry' : 'entries'}: ${result.errors[0].message}`,
        );
      }
      await loadData();
    } catch (err: unknown) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to sync pending LPG entries.',
      );
    } finally {
      setIsSyncingPending(false);
    }
  }, [propertyId, isOnline, loadData]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (isOnline) {
        const result = await syncPendingLpgEntries({ propertyId, isOnline: true });
        if (active && result.failed > 0 && result.errors.length > 0) {
          setSyncError(
            `Could not sync ${result.failed} queued LPG ${result.failed === 1 ? 'entry' : 'entries'}: ${result.errors[0].message}`,
          );
        }
      }
      if (active) {
        await loadData();
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [propertyId, isOnline, loadData]);

  const handleSaveEntry = async (input: LpgEntryCreateInput) => {
    setSyncError(null);
    const saved = await createLpgEntry({ input, isOnline });
    await loadData();
    return saved;
  };

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="p-3.5 rounded-xl bg-brand-copper-warm/15 border border-brand-gold-sunset/50 text-brand-gold-sunset text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {syncError && (
        <div className="p-3.5 rounded-xl bg-brand-copper-warm/15 border border-brand-gold-sunset/50 text-brand-gold-sunset text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{syncError}</span>
        </div>
      )}

      {pendingCount > 0 && (
        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/80 border border-brand-gold-sunset/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-brand-gold-sunset">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              {pendingCount} offline LPG {pendingCount === 1 ? 'entry is' : 'entries are'} awaiting
              server confirmation.
            </span>
          </div>
          <button
            type="button"
            disabled={!isOnline || isSyncingPending}
            onClick={handleSyncPending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-emerald-electric text-brand-midnight hover:bg-brand-emerald-fresh disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPending ? 'animate-spin' : ''}`} />
            <span>{isSyncingPending ? 'Syncing…' : 'Sync Pending Now'}</span>
          </button>
        </div>
      )}

      <LpgEntryForm
        propertyId={propertyId}
        isOnline={isOnline}
        onSaveEntry={handleSaveEntry}
      />
      <LpgHistoryPanel entries={entries} />
    </div>
  );
};
