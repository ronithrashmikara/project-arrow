import React, { useState, useEffect, useCallback } from 'react';
import { DEFAULT_PROPERTY_ID } from '../services/waterService';
import {
  createScope3Entry,
  fetchFoodCategories,
  fetchScope3Entries,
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

  const loadData = useCallback(async () => {
    const [categories, { entries: loadedEntries }] = await Promise.all([
      fetchFoodCategories(isOnline),
      fetchScope3Entries(propertyId, isOnline),
    ]);
    setFoodCategories(categories);
    setEntries(loadedEntries);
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
