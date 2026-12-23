/**
 * Water Meter Reading Module types aligned with db/migrations/002_monthly_data_evidence.sql
 * (`water_meters`, `water_entries`, and `evidence`).
 */

export type WaterMeterSource =
  | 'nwsdb'
  | 'borehole'
  | 'well'
  | 'bowser'
  | 'rainwater'
  | 'desalination'
  | 'sub_meter'
  | 'other';

export interface WaterMeter {
  id: string;
  property_id: string;
  name: string;
  source: WaterMeterSource;
  meter_number?: string | null;
  max_reading?: number | null;
  is_active: boolean;
  created_at: string;
  latest_reading?: number | null;
  latest_reading_period?: string | null;
}

export interface WaterMeterCreateInput {
  property_id: string;
  name: string;
  source: WaterMeterSource;
  meter_number?: string | null;
  max_reading?: number | null;
  is_active: boolean;
}

export interface WaterEvidenceAttachment {
  file_name: string;
  file_hash: string;
  file_url?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  uploaded_by?: string | null;
  uploaded_at: string;
}

export interface WaterReading {
  id: string;
  submission_id?: string | null;
  property_id: string;
  meter_id: string;
  meter_name: string;
  period: string; // YYYY-MM-01
  previous_reading: number;
  current_reading: number;
  volume_m3: number;
  is_rollover: boolean;
  formula_used: string;
  notes?: string | null;
  recorded_by?: string | null;
  evidence?: WaterEvidenceAttachment | null;
  created_at: string;
  sync_status?: 'synced' | 'queued_offline';
}

export interface WaterReadingCreateInput {
  property_id: string;
  submission_id?: string | null;
  meter_id: string;
  period: string; // YYYY-MM-01
  previous_reading: number;
  current_reading: number;
  is_rollover: boolean;
  notes?: string | null;
  recorded_by?: string | null;
  evidence?: WaterEvidenceAttachment | null;
}

export interface WaterSourceOption {
  value: WaterMeterSource;
  label: string;
  shortLabel: string;
}

export const WATER_SOURCE_OPTIONS: readonly WaterSourceOption[] = [
  { value: 'nwsdb', label: 'NWSDB Mains Water', shortLabel: 'NWSDB' },
  { value: 'borehole', label: 'Borehole / Tube Well', shortLabel: 'Borehole' },
  { value: 'well', label: 'Open / Dug Well', shortLabel: 'Well' },
  { value: 'bowser', label: 'Water Bowser / Tanker', shortLabel: 'Tanker' },
  { value: 'rainwater', label: 'Rainwater Harvesting', shortLabel: 'Rainwater' },
  { value: 'desalination', label: 'Desalination / RO Plant', shortLabel: 'Desalination' },
  { value: 'sub_meter', label: 'Internal Sub-Meter', shortLabel: 'Sub-Meter' },
  { value: 'other', label: 'Other Water Source', shortLabel: 'Other' },
];

export function getWaterSourceLabel(source: WaterMeterSource): string {
  return WATER_SOURCE_OPTIONS.find((opt) => opt.value === source)?.shortLabel || source;
}
