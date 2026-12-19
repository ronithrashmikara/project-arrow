import React, { useState } from 'react';
import { computeSha256, ledgerRepository } from '../services/ledgerStore';
import type { LedgerWriter } from '../services/contracts';
import {
  buildManualEntryPayload,
  buildManualLedgerEntry,
  calculateLpgKg,
  CylinderSizeKg,
  getManualCategoryMeta,
  ManualEntryCategory,
  validateManualEntryInput,
} from '../config/manualCategories';

interface UseManualEntryOptions {
  isOnline: boolean;
  onSubmitted?: () => void;
  ledgerWriter?: Pick<LedgerWriter, 'add'>;
}

export interface ManualEntrySuccessInfo {
  summary: string;
  hash: string;
  offline: boolean;
}

/**
 * Manages Manual & Scope 3 activity form state, validation,
 * SHA-256 evidence hashing, and ledger persistence.
 */
export function useManualEntry({
  isOnline,
  onSubmitted,
  ledgerWriter = ledgerRepository,
}: UseManualEntryOptions) {
  const [category, setCategory] = useState<ManualEntryCategory>('sub_meter_electricity');
  const [activityDate, setActivityDate] = useState<string>(
    new Date().toISOString().slice(0, 10),
  );
  const [quantity, setQuantity] = useState<string>('');
  const [cylinderSize, setCylinderSize] = useState<CylinderSizeKg>('37.5');
  const [cylinderCount, setCylinderCount] = useState<string>('1');
  const [referenceLabel, setReferenceLabel] = useState<string>('');
  const [submittedBy, setSubmittedBy] = useState<string>('Hotel Sustainability Rep');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<ManualEntrySuccessInfo | null>(null);

  const selectedMeta = getManualCategoryMeta(category);
  const isLpg = category === 'lpg_refill';
  const computedLpgKg = isLpg ? calculateLpgKg(cylinderCount, cylinderSize) : 0;

  const selectCategory = (nextCategory: ManualEntryCategory) => {
    setCategory(nextCategory);
    setError(null);
    setSuccessInfo(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessInfo(null);

    const input = {
      category,
      activityDate,
      quantity,
      cylinderSize,
      cylinderCount,
      referenceLabel,
      submittedBy,
      notes,
    };

    const { error: validationError, numericQuantity } = validateManualEntryInput(
      input,
      selectedMeta,
    );
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);

    try {
      const timestamp = new Date().toISOString();
      const payload = buildManualEntryPayload(input, selectedMeta, numericQuantity, timestamp);
      const evidenceHash = await computeSha256(JSON.stringify(payload));
      const { entry, summaryValue } = buildManualLedgerEntry({
        input,
        meta: selectedMeta,
        finalNumeric: numericQuantity,
        payload,
        evidenceHash,
        timestamp,
        isOnline,
      });

      ledgerWriter.add(entry);

      setSuccessInfo({
        summary: `${selectedMeta.label}: ${summaryValue}`,
        hash: evidenceHash,
        offline: !isOnline,
      });

      setQuantity('');
      setCylinderCount('1');
      setReferenceLabel('');
      setNotes('');
      onSubmitted?.();
    } catch (err: any) {
      setError(err?.message || 'Unable to save entry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return {
    category,
    selectCategory,
    selectedMeta,
    isLpg,
    computedLpgKg,
    activityDate,
    setActivityDate,
    quantity,
    setQuantity,
    cylinderSize,
    setCylinderSize,
    cylinderCount,
    setCylinderCount,
    referenceLabel,
    setReferenceLabel,
    submittedBy,
    setSubmittedBy,
    notes,
    setNotes,
    submitting,
    error,
    successInfo,
    handleSubmit,
  };
}
