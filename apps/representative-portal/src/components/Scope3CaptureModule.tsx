import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { DEFAULT_PROPERTY_ID } from '../services/waterService';
import {
  createScope3Entry,
  fetchFoodCategories,
  fetchScope3Entries,
  syncPendingScope3Entries,
} from '../services/scope3Service';
import { saveScope3Batch } from '../services/scope3ReceiptOcr';
import {
  FoodCategoryItem,
  Scope3BatchSaveResult,
  Scope3Entry,
  Scope3EntryCreateInput,
  STARTER_FOOD_CATEGORIES,
} from '../types/scope3';
import { Scope3EntryForm } from './scope3/Scope3EntryForm';
import { Scope3HistoryPanel } from './scope3/Scope3HistoryPanel';

interface Scope3CaptureModuleProps {
  isOnline: boolean;
  propertyId?: string;
}

export const Scope3CaptureModule: React.FC<Scope3CaptureModuleProps> = ({
  isOnline,
  propertyId = DEFAULT_PROPERTY_ID,
}) => {
  const [foodCategories, setFoodCategories] =
    useState<FoodCategoryItem[]>(STARTER_FOOD_CATEGORIES);
  const [entries, setEntries] = useState<Scope3Entry[]>([]);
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
      const [categories, { entries: loadedEntries }] = await Promise.all([
        fetchFoodCategories(isOnline),
        fetchScope3Entries(propertyId, isOnline),
      ]);
      setFoodCategories(categories);
      setEntries(loadedEntries);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load Scope 3 activity entries.',
      );
    }
  }, [propertyId, isOnline]);

  const handleSyncPending = useCallback(async () => {
    if (!isOnline) return;
    setIsSyncingPending(true);
    setSyncError(null);
    try {
      const result = await syncPendingScope3Entries({ propertyId, isOnline });
      if (result.failed > 0 && result.errors.length > 0) {
        setSyncError(
          `Could not sync ${result.failed} queued Scope 3 ${result.failed === 1 ? 'entry' : 'entries'}: ${result.errors[0].message}`,
        );
      }
      await loadData();
    } catch (err: unknown) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to sync pending Scope 3 entries.',
      );
    } finally {
      setIsSyncingPending(false);
    }
  }, [propertyId, isOnline, loadData]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (isOnline) {
        const result = await syncPendingScope3Entries({ propertyId, isOnline: true });
        if (active && result.failed > 0 && result.errors.length > 0) {
          setSyncError(
            `Could not sync ${result.failed} queued Scope 3 ${result.failed === 1 ? 'entry' : 'entries'}: ${result.errors[0].message}`,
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

  const handleSaveEntry = async (input: Scope3EntryCreateInput) => {
    setSyncError(null);
    const saved = await createScope3Entry({
      input,
      foodCategories,
      isOnline,
    });
    await loadData();
    return saved;
  };

  const handleSaveBatch = async (
    items: Scope3EntryCreateInput[],
  ): Promise<Scope3BatchSaveResult> => {
    const result = await saveScope3Batch({
      items,
      foodCategories,
      isOnline,
    });
    await loadData();
    return result;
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
              {pendingCount} offline Scope 3 {pendingCount === 1 ? 'entry is' : 'entries are'}{' '}
              awaiting server confirmation.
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

      <Scope3EntryForm
        propertyId={propertyId}
        foodCategories={foodCategories}
        isOnline={isOnline}
        onSaveEntry={handleSaveEntry}
        onSaveBatch={handleSaveBatch}
      />

      <Scope3HistoryPanel entries={entries} />
    </div>
  );
};
