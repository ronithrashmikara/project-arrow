import React, { useState, useEffect, useCallback } from 'react';
import { AlertTriangle } from 'lucide-react';
import { DEFAULT_PROPERTY_ID } from '../services/waterService';
import {
  createScope3Entry,
  fetchFoodCategories,
  fetchScope3Entries,
} from '../services/scope3Service';
import {
  FoodCategoryItem,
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

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveEntry = async (input: Scope3EntryCreateInput) => {
    const saved = await createScope3Entry({
      input,
      foodCategories,
      isOnline,
    });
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

      <Scope3EntryForm
        propertyId={propertyId}
        foodCategories={foodCategories}
        isOnline={isOnline}
        onSaveEntry={handleSaveEntry}
      />

      <Scope3HistoryPanel entries={entries} />
    </div>
  );
};
