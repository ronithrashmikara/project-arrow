import React from 'react';
import { Zap, Droplets, Flame, Fuel } from 'lucide-react';
import { DocumentType } from '../types/ocr';

export interface BillTypeOption {
  id: DocumentType;
  label: string;
  icon: React.ElementType;
  sub: string;
}

export const MAX_BILL_FILE_SIZE_BYTES = 15 * 1024 * 1024;

export const DOCUMENT_TYPES: readonly BillTypeOption[] = [
  { id: 'electricity_bill', label: 'Electricity', icon: Zap, sub: 'CEB / LECO' },
  { id: 'water_bill', label: 'Water', icon: Droplets, sub: 'NWSDB' },
  { id: 'lpg_receipt', label: 'LPG Gas', icon: Flame, sub: 'Litro / Laugfs' },
  { id: 'generator_fuel', label: 'Fuel / Diesel', icon: Fuel, sub: 'CEYPETCO / LIOC' },
];

/** Validate an uploaded bill image file before previewing or sending to OCR. */
export function validateBillImageFile(file: File): string | null {
  if (!file.type.startsWith('image/')) {
    return 'Please upload an image file (JPEG, PNG, WebP).';
  }
  if (file.size > MAX_BILL_FILE_SIZE_BYTES) {
    return 'File size exceeds the 15MB limit.';
  }
  return null;
}

/** Find the display label for a DocumentType. */
export function getBillTypeLabel(type: DocumentType): string | undefined {
  return DOCUMENT_TYPES.find((d) => d.id === type)?.label;
}
