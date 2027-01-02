/**
 * TypeScript contracts for Deliverable #8:
 * - LPG Cylinder Entry Module
 * - TTVC Excel Import with Row-Level Validation
 *
 * Mirrors `services/ocr-service/app/schemas/lpg_ttvc.py`.
 */

export interface LpgEvidenceAttachment {
  file_name: string;
  file_hash: string;
  file_url?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  uploaded_by?: string | null;
  uploaded_at: string;
}

export interface LpgEntryCreateInput {
  property_id: string;
  /** Stable client-generated idempotency key unique per (property_id, operation_id). */
  operation_id?: string | null;
  submission_id?: string | null;
  period: string; // YYYY-MM-01
  cylinder_size_kg: number;
  cylinder_count: number;
  supplier?: string | null;
  cost_lkr?: number | null;
  invoice_ref?: string | null;
  notes?: string | null;
  recorded_by?: string | null;
  evidence?: LpgEvidenceAttachment | null;
}

export interface LpgEntry {
  id: string;
  /** Stable client-side correlation ID retained across offline replay and ledger sync. */
  client_id?: string | null;
  /** Stable client-generated idempotency key echoed by the backend. */
  operation_id?: string | null;
  property_id: string;
  submission_id?: string | null;
  period: string;
  cylinder_size_kg: number;
  cylinder_count: number;
  total_weight_kg: number;
  unit: string;
  supplier?: string | null;
  cost_lkr?: number | null;
  invoice_ref?: string | null;
  notes?: string | null;
  recorded_by?: string | null;
  evidence?: LpgEvidenceAttachment | null;
  created_at: string;
  sync_status?: 'synced' | 'pending' | 'queued_offline';
}

export type LpgSizePreset = '12.5' | '37.5' | '5' | 'custom';

export const LPG_CYLINDER_SIZE_PRESETS: {
  id: LpgSizePreset;
  label: string;
  subtitle: string;
  kg?: number;
}[] = [
  { id: '37.5', label: '37.5 kg', subtitle: 'Commercial Kitchen', kg: 37.5 },
  { id: '12.5', label: '12.5 kg', subtitle: 'Standard Domestic', kg: 12.5 },
  { id: '5', label: '5 kg', subtitle: 'Compact / Pantry', kg: 5 },
  { id: 'custom', label: 'Custom', subtitle: 'Other Cylinder Size' },
];

// ---------------------------------------------------------------------------
// TTVC Excel Validation & Import Contracts
// ---------------------------------------------------------------------------

export interface TtvcRawRowInput {
  row_number: number;
  period?: string | null;
  property?: string | null;
  category?: string | null;
  quantity?: number | string | null;
  unit?: string | null;
  cost_lkr?: number | string | null;
  scope?: 'Scope 1' | 'Scope 2' | 'Scope 3' | string | null;
  raw_details: Record<string, string>;
}

export interface TtvcRowIssue {
  row_number: number;
  field: string;
  code: string;
  message: string;
}

export interface TtvcValidatedRow {
  row_number: number;
  is_valid: boolean;
  period: string;
  property?: string | null;
  category: string;
  quantity?: number | null;
  unit?: string | null;
  cost_lkr?: number | null;
  scope: 'Scope 1' | 'Scope 2' | 'Scope 3';
  display_value: string;
  errors: TtvcRowIssue[];
  raw_details: Record<string, string>;
}

export interface TtvcValidateRequest {
  property_id: string;
  file_name: string;
  file_hash?: string | null;
  headers: string[];
  is_matrix_format: boolean;
  rows: TtvcRawRowInput[];
}

export interface TtvcValidateResponse {
  property_id: string;
  file_name: string;
  total_rows: number;
  valid_count: number;
  invalid_count: number;
  missing_columns: string[];
  valid_rows: TtvcValidatedRow[];
  invalid_rows: TtvcValidatedRow[];
  all_rows: TtvcValidatedRow[];
}

export interface TtvcImportRequest extends TtvcValidateRequest {
  imported_by: string;
  skip_invalid: boolean;
}

export interface TtvcImportResponse {
  import_job_id: string;
  property_id: string;
  file_name: string;
  file_hash?: string | null;
  status: string;
  rows_imported: number;
  rows_skipped: number;
  imported_rows: TtvcValidatedRow[];
  skipped_rows: TtvcValidatedRow[];
  error_summary: TtvcRowIssue[];
  imported_by: string;
  completed_at: string;
  sync_status?: 'synced' | 'pending';
}
