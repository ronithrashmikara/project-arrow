import React, { useState, useEffect, useCallback } from 'react';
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

  const loadData = useCallback(async () => {
    const { entries: loaded } = await fetchLpgEntries(propertyId, isOnline);
    setEntries(loaded);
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
      <LpgEntryForm
        propertyId={propertyId}
        isOnline={isOnline}
        onSaveEntry={handleSaveEntry}
      />
      <LpgHistoryPanel entries={entries} />
    </div>
  );
};
