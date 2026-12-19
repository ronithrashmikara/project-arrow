import React from 'react';
import { Gauge, Flame, Recycle, Shirt, Car } from 'lucide-react';
import type { LedgerEntry } from '../services/ledgerStore';

export type ManualEntryCategory =
  | 'sub_meter_electricity'
  | 'sub_meter_water'
  | 'lpg_refill'
  | 'waste_haulage'
  | 'outsourced_laundry'
  | 'guest_transport';

export type GhgScope = 'Scope 1' | 'Scope 2' | 'Scope 3';

export type CylinderSizeKg = '12.5' | '37.5';

export interface ManualCategoryMeta {
  id: ManualEntryCategory;
  label: string;
  subLabel: string;
  scope: GhgScope;
  unit: string;
  icon: React.ElementType;
  placeholder: string;
}

export const MANUAL_CATEGORIES: readonly ManualCategoryMeta[] = [
  {
    id: 'sub_meter_electricity',
    label: 'Sub-Meter Electricity',
    subLabel: 'Generator / Wing Meter',
    scope: 'Scope 2',
    unit: 'kWh',
    icon: Gauge,
    placeholder: 'e.g. 425.5',
  },
  {
    id: 'sub_meter_water',
    label: 'Sub-Meter Water',
    subLabel: 'Borehole / Tank Meter',
    scope: 'Scope 3',
    unit: 'm³',
    icon: Gauge,
    placeholder: 'e.g. 38.0',
  },
  {
    id: 'lpg_refill',
    label: 'LPG Cylinder Refills',
    subLabel: '12.5 kg / 37.5 kg Kitchen',
    scope: 'Scope 1',
    unit: 'kg',
    icon: Flame,
    placeholder: 'Number of cylinders',
  },
  {
    id: 'waste_haulage',
    label: 'Waste Haulage',
    subLabel: 'Solid / Organic Waste',
    scope: 'Scope 3',
    unit: 'kg',
    icon: Recycle,
    placeholder: 'e.g. 180',
  },
  {
    id: 'outsourced_laundry',
    label: 'Outsourced Laundry',
    subLabel: 'Linen Weight Dispatched',
    scope: 'Scope 3',
    unit: 'kg',
    icon: Shirt,
    placeholder: 'e.g. 310',
  },
  {
    id: 'guest_transport',
    label: 'Guest Transport',
    subLabel: 'Safari / Airport Transfers',
    scope: 'Scope 3',
    unit: 'km',
    icon: Car,
    placeholder: 'e.g. 145',
  },
];

export const SCOPE_BADGE_STYLES: Readonly<Record<GhgScope, string>> = {
  'Scope 1': 'bg-brand-gold-sunset/15 border-brand-gold-sunset/40 text-brand-gold-sunset',
  'Scope 2': 'bg-brand-emerald-electric/15 border-brand-emerald-electric/40 text-brand-emerald-mint',
  'Scope 3': 'bg-brand-teal-atmospheric/70 border-brand-teal-mountain text-brand-seaglass',
};

export function getManualCategoryMeta(category: ManualEntryCategory): ManualCategoryMeta {
  return MANUAL_CATEGORIES.find((c) => c.id === category) || MANUAL_CATEGORIES[0];
}

export function calculateLpgKg(cylinderCount: string, cylinderSize: CylinderSizeKg): number {
  return (parseFloat(cylinderCount) || 0) * parseFloat(cylinderSize);
}

export interface ManualEntryInput {
  category: ManualEntryCategory;
  activityDate: string;
  quantity: string;
  cylinderSize: CylinderSizeKg;
  cylinderCount: string;
  referenceLabel: string;
  submittedBy: string;
  notes: string;
}

export function validateManualEntryInput(
  input: ManualEntryInput,
  meta: ManualCategoryMeta,
): { error: string | null; numericQuantity: number } {
  const isLpg = input.category === 'lpg_refill';
  const finalNumeric = isLpg
    ? calculateLpgKg(input.cylinderCount, input.cylinderSize)
    : parseFloat(input.quantity);

  if (!finalNumeric || finalNumeric <= 0 || Number.isNaN(finalNumeric)) {
    return {
      error: isLpg
        ? 'Please enter a valid number of LPG cylinders (at least 1).'
        : `Please enter a valid positive value in ${meta.unit}.`,
      numericQuantity: 0,
    };
  }

  if (!input.submittedBy.trim()) {
    return {
      error: 'Please enter your name or staff ID.',
      numericQuantity: 0,
    };
  }

  return { error: null, numericQuantity: finalNumeric };
}

export function buildManualEntryPayload(
  input: ManualEntryInput,
  meta: ManualCategoryMeta,
  finalNumeric: number,
  timestamp: string,
) {
  const isLpg = input.category === 'lpg_refill';
  return {
    category: input.category,
    scope: meta.scope,
    quantity: finalNumeric,
    unit: meta.unit,
    activityDate: input.activityDate,
    referenceLabel: isLpg
      ? `${input.cylinderCount} × ${input.cylinderSize}kg cylinders`
      : input.referenceLabel.trim() || meta.label,
    notes: input.notes.trim(),
    submittedBy: input.submittedBy.trim(),
    timestamp,
  };
}

export function buildManualLedgerEntry(params: {
  input: ManualEntryInput;
  meta: ManualCategoryMeta;
  finalNumeric: number;
  payload: ReturnType<typeof buildManualEntryPayload>;
  evidenceHash: string;
  timestamp: string;
  isOnline: boolean;
}): { entry: LedgerEntry; summaryValue: string } {
  const { input, meta, finalNumeric, payload, evidenceHash, timestamp, isOnline } = params;
  const isLpg = input.category === 'lpg_refill';
  const summaryValue = isLpg
    ? `${finalNumeric.toLocaleString()} kg (${input.cylinderCount} × ${input.cylinderSize}kg)`
    : `${finalNumeric.toLocaleString()} ${meta.unit}`;

  const entry: LedgerEntry = {
    id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: 'manual_entry',
    category: meta.label,
    scope: meta.scope,
    summaryValue,
    numericValue: finalNumeric,
    unit: meta.unit,
    periodOrDate: input.activityDate,
    accountOrRef: payload.referenceLabel,
    submittedBy: input.submittedBy.trim(),
    timestamp,
    evidenceHash,
    syncStatus: isOnline ? 'synced' : 'queued_offline',
    details: payload,
  };

  return { entry, summaryValue };
}
