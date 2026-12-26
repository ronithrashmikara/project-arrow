import React, { useState, useEffect, useCallback } from 'react';
import { AlertTriangle } from 'lucide-react';
import { DEFAULT_PROPERTY_ID } from '../services/waterService';
import { createLpgEntry, fetchLpgEntries } from '../services/lpgTtvcService';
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

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveEntry = async (input: LpgEntryCreateInput) => {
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

      <LpgEntryForm
        propertyId={propertyId}
        isOnline={isOnline}
        onSaveEntry={handleSaveEntry}
      />
      <LpgHistoryPanel entries={entries} />
    </div>
  );
};
