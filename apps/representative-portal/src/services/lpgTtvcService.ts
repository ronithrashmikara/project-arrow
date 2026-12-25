/**
 * LPG Cylinder Entry & TTVC Excel Validation/Import Service Layer.
 *
 * - API-first (`GET/POST /api/v1/lpg/entries`, `POST /api/v1/ttvc/validate`,
 *   `POST /api/v1/ttvc/import`) with seamless localStorage fallback so the UI
 *   works end-to-end offline or without a live PostgreSQL connection.
 * - Logs every saved LPG refill and confirmed TTVC import to Confirmed Ledger History.
 */

import {
  LpgEntry,
  LpgEntryCreateInput,
  TtvcImportRequest,
  TtvcImportResponse,
  TtvcRawRowInput,
  TtvcRowIssue,
  TtvcValidatedRow,
  TtvcValidateRequest,
  TtvcValidateResponse,
} from '../types/lpgTtvc';
import {
  addLedgerEntries,
  addLedgerEntry,
  computeSha256,
  LedgerEntry,
} from './ledgerStore';
import { DEFAULT_PROPERTY_ID } from './waterService';

const API_BASE_URL = 'http://localhost:8000/api/v1';
const REQUEST_TIMEOUT_MS = 10_000;

const LPG_STORAGE_KEY = 'project_arrow_lpg_entries_v1';
const TTVC_IMPORTED_KEYS_STORAGE = 'project_arrow_ttvc_imported_keys_v1';

const DEFAULT_DEMO_LPG_ENTRIES: LpgEntry[] = [
  {
    id: 'lpg-demo-01',
    property_id: DEFAULT_PROPERTY_ID,
    period: '2026-10-01',
    cylinder_size_kg: 37.5,
    cylinder_count: 6,
    total_weight_kg: 225,
    unit: 'kg',
    supplier: 'Litro Gas Commercial',
    cost_lkr: 74500,
    invoice_ref: 'LG-2026-1042',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-25T11:20:00.000Z',
    sync_status: 'synced',
  },
  {
    id: 'lpg-demo-02',
    property_id: DEFAULT_PROPERTY_ID,
    period: '2026-10-01',
    cylinder_size_kg: 12.5,
    cylinder_count: 4,
    total_weight_kg: 50,
    unit: 'kg',
    supplier: 'LAUGFS Gas Dealer',
    cost_lkr: 15200,
    invoice_ref: 'LF-2026-0891',
    recorded_by: 'Hotel Sustainability Rep',
    created_at: '2026-10-28T15:10:00.000Z',
    sync_status: 'synced',
  },
];

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

// ---------------------------------------------------------------------------
// LPG Cylinder Storage & API
// ---------------------------------------------------------------------------

function loadLocalLpgEntries(): LpgEntry[] {
  try {
    const raw = localStorage.getItem(LPG_STORAGE_KEY);
    if (!raw) {
      saveLocalLpgEntries(DEFAULT_DEMO_LPG_ENTRIES);
      return DEFAULT_DEMO_LPG_ENTRIES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_DEMO_LPG_ENTRIES;
  } catch {
    return DEFAULT_DEMO_LPG_ENTRIES;
  }
}

function saveLocalLpgEntries(entries: LpgEntry[]): void {
  try {
    localStorage.setItem(LPG_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

function sortLpgNewestFirst(entries: LpgEntry[]): LpgEntry[] {
  return [...entries].sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    return pCmp !== 0 ? pCmp : b.created_at.localeCompare(a.created_at);
  });
}

function validateLpgInput(input: LpgEntryCreateInput): void {
  if (!input.period) {
    throw new Error('Please select a billing month.');
  }
  if (!Number.isFinite(input.cylinder_size_kg) || input.cylinder_size_kg <= 0) {
    throw new Error('Cylinder size (kg) must be greater than zero.');
  }
  if (input.cylinder_size_kg > 5000) {
    throw new Error('Cylinder size exceeds realistic limits (max 5,000 kg).');
  }
  if (!Number.isInteger(input.cylinder_count) || input.cylinder_count <= 0) {
    throw new Error('Cylinder count must be a whole number greater than zero.');
  }
  if (input.cost_lkr != null && (!Number.isFinite(input.cost_lkr) || input.cost_lkr < 0)) {
    throw new Error('Total cost (LKR) cannot be negative.');
  }
}

/** Load LPG cylinder entries for a property (API-first with localStorage fallback). */
export async function fetchLpgEntries(
  propertyId: string = DEFAULT_PROPERTY_ID,
  isOnline: boolean = navigator.onLine,
): Promise<{ entries: LpgEntry[]; fromBackend: boolean }> {
  const localEntries = loadLocalLpgEntries().filter((e) => e.property_id === propertyId);

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/lpg/entries?property_id=${encodeURIComponent(propertyId)}`,
      );
      if (res.ok) {
        const remoteEntries: LpgEntry[] = await res.json();
        if (remoteEntries.length > 0) {
          const sorted = sortLpgNewestFirst(remoteEntries);
          saveLocalLpgEntries(sorted);
          return { entries: sorted, fromBackend: true };
        }
      }
    } catch {
      // Fallback to local cache
    }
  }

  return { entries: sortLpgNewestFirst(localEntries), fromBackend: false };
}

/** Validate, save (API-first + localStorage fallback), and log an LPG entry to Confirmed Ledger. */
export async function createLpgEntry(params: {
  input: LpgEntryCreateInput;
  isOnline: boolean;
}): Promise<LpgEntry> {
  const { input, isOnline } = params;

  validateLpgInput(input);

  let saved: LpgEntry | null = null;

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/lpg/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const remote: LpgEntry = await res.json();
        saved = { ...remote, sync_status: 'synced' };
      } else if (res.status === 422) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          typeof errBody?.detail === 'string'
            ? errBody.detail
            : 'Please verify the LPG cylinder entry values.',
        );
      }
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        (err.message.includes('greater than zero') ||
          err.message.includes('negative') ||
          err.message.includes('realistic') ||
          err.message.includes('verify the LPG'))
      ) {
        throw err;
      }
      // Network failure -> fall back to local persistence
    }
  }

  if (!saved) {
    const sizeKg = Math.round(input.cylinder_size_kg * 10000) / 10000;
    const totalWeightKg = Math.round(sizeKg * input.cylinder_count * 10000) / 10000;
    saved = {
      id: `lpg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      property_id: input.property_id,
      submission_id: input.submission_id ?? null,
      period: input.period,
      cylinder_size_kg: sizeKg,
      cylinder_count: input.cylinder_count,
      total_weight_kg: totalWeightKg,
      unit: 'kg',
      supplier: input.supplier?.trim() || null,
      cost_lkr: input.cost_lkr != null ? Math.round(input.cost_lkr * 100) / 100 : null,
      invoice_ref: input.invoice_ref?.trim() || null,
      notes: input.notes?.trim() || null,
      recorded_by: input.recorded_by?.trim() || 'Hotel Sustainability Rep',
      evidence: input.evidence ?? null,
      created_at: new Date().toISOString(),
      sync_status: isOnline ? 'synced' : 'queued_offline',
    };
  }

  const existing = loadLocalLpgEntries();
  saveLocalLpgEntries(sortLpgNewestFirst([saved, ...existing.filter((e) => e.id !== saved!.id)]));

  const evidenceHash =
    saved.evidence?.file_hash || (await computeSha256(JSON.stringify(saved)));

  addLedgerEntry({
    id: `lpg-${saved.id}`,
    source: 'manual_entry',
    category: `LPG Cylinders (${saved.cylinder_size_kg} kg)`,
    scope: 'Scope 1',
    summaryValue: `${saved.total_weight_kg.toLocaleString()} kg (${saved.cylinder_count} × ${saved.cylinder_size_kg} kg)`,
    numericValue: saved.total_weight_kg,
    unit: 'kg',
    periodOrDate: saved.period.slice(0, 7),
    accountOrRef:
      saved.invoice_ref ||
      saved.supplier ||
      `${saved.cylinder_count} × ${saved.cylinder_size_kg} kg cylinders`,
    submittedBy: saved.recorded_by || 'Hotel Sustainability Rep',
    timestamp: saved.created_at,
    evidenceHash,
    syncStatus: saved.sync_status === 'queued_offline' ? 'queued_offline' : 'synced',
    details: {
      cylinder_size_kg: saved.cylinder_size_kg,
      cylinder_count: saved.cylinder_count,
      total_weight_kg: saved.total_weight_kg,
      supplier: saved.supplier,
      cost_lkr: saved.cost_lkr,
      invoice_ref: saved.invoice_ref,
      photo_attached: Boolean(saved.evidence),
      notes: saved.notes,
    },
  });

  return saved;
}

// ---------------------------------------------------------------------------
// TTVC Validation & Import (API-First + Offline Mirror)
// ---------------------------------------------------------------------------

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const CATEGORY_HEADER_KEYS = ['category', 'utility', 'source', 'type', 'activity', 'item'];
const PERIOD_HEADER_KEYS = ['month', 'period', 'date', 'year'];
const QUANTITY_HEADER_KEYS = [
  'quantity',
  'qty',
  'usage',
  'consumption',
  'kwh',
  'm3',
  'kg',
  'liters',
  'litres',
  'amount',
  'value',
];

function inferScopeLocal(category: string, unit: string): 'Scope 1' | 'Scope 2' | 'Scope 3' {
  const combined = `${category} ${unit}`.toUpperCase();
  if (
    combined.includes('FUEL') ||
    combined.includes('LPG') ||
    combined.includes('DIESEL') ||
    combined.includes('PETROL') ||
    combined.includes('GENERATOR') ||
    combined.includes('GAS')
  ) {
    return 'Scope 1';
  }
  if (
    combined.includes('ELECTRICITY') ||
    combined.includes('KWH') ||
    combined.includes('UTILITIES · ELECTRICITY') ||
    combined.includes('GRID')
  ) {
    return 'Scope 2';
  }
  return 'Scope 3';
}

function normalizePeriodLocal(raw?: string | null): string | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
  if (iso) {
    const year = parseInt(iso[1], 10);
    const month = parseInt(iso[2], 10);
    const day = iso[3] ? parseInt(iso[3], 10) : 1;
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  const ym = text.match(/^(\d{4})\s+([A-Za-z]{3,9})$/);
  if (ym) {
    const year = parseInt(ym[1], 10);
    const month = MONTH_NAME_TO_NUM[ym[2].slice(0, 3).toLowerCase()];
    if (month && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  const my = text.match(/^([A-Za-z]{3,9})[\s\-/]+(\d{4})$/);
  if (my) {
    const month = MONTH_NAME_TO_NUM[my[1].slice(0, 3).toLowerCase()];
    const year = parseInt(my[2], 10);
    if (month && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

function parseNumericLocal(raw?: number | string | null): {
  value: number | null;
  missing: boolean;
} {
  if (raw === null || raw === undefined) return { value: null, missing: true };
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { value: raw, missing: false } : { value: null, missing: false };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) return { value: null, missing: true };
  const cleaned = trimmed.replace(/,/g, '');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return { value: null, missing: false };
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? { value: num, missing: false } : { value: null, missing: false };
}

function detectMissingColumnsLocal(headers: string[]): string[] {
  if (headers.length === 0) return [];
  const lowered = headers.map((h) => h.trim().toLowerCase()).filter(Boolean);
  const missing: string[] = [];
  if (!lowered.some((h) => CATEGORY_HEADER_KEYS.some((k) => h.includes(k)))) {
    missing.push('Category');
  }
  if (!lowered.some((h) => PERIOD_HEADER_KEYS.some((k) => h.includes(k)))) {
    missing.push('Period / Billing Month');
  }
  if (!lowered.some((h) => QUANTITY_HEADER_KEYS.some((k) => h.includes(k)))) {
    missing.push('Quantity / Value');
  }
  return missing;
}

function loadImportedFingerprints(): Set<string> {
  try {
    const raw = localStorage.getItem(TTVC_IMPORTED_KEYS_STORAGE);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function saveImportedFingerprints(keys: Set<string>): void {
  try {
    localStorage.setItem(TTVC_IMPORTED_KEYS_STORAGE, JSON.stringify(Array.from(keys)));
  } catch {
    // Ignore quota errors
  }
}

function buildRowFingerprint(
  propertyId: string,
  period: string,
  category: string,
  unit: string | null | undefined,
  quantity: number,
): string {
  return [
    propertyId,
    period,
    category.toLowerCase(),
    (unit || '').toLowerCase(),
    (Math.round(quantity * 10000) / 10000).toString(),
  ].join('|');
}

/** Local mirror of POST /api/v1/ttvc/validate for offline fallback. */
export function validateTtvcRowsLocal(request: TtvcValidateRequest): TtvcValidateResponse {
  const missingColumns = request.is_matrix_format
    ? []
    : detectMissingColumnsLocal(request.headers);

  const previouslyImported = loadImportedFingerprints();
  const seenInBatch = new Map<string, number>();

  const allRows: TtvcValidatedRow[] = [];
  const validRows: TtvcValidatedRow[] = [];
  const invalidRows: TtvcValidatedRow[] = [];

  for (const raw of request.rows as TtvcRawRowInput[]) {
    const issues: TtvcRowIssue[] = [];
    const rowNum = raw.row_number;

    for (const col of missingColumns) {
      issues.push({
        row_number: rowNum,
        field: col.toLowerCase(),
        code: 'missing_column',
        message: `Missing required column: ${col}.`,
      });
    }

    const category = (raw.category || '').trim();
    if (!category) {
      issues.push({
        row_number: rowNum,
        field: 'category',
        code: 'missing_required',
        message: 'Category is required.',
      });
    }

    const rawPeriod = (raw.period || '').trim();
    const normalizedPeriod = normalizePeriodLocal(rawPeriod);
    if (!normalizedPeriod) {
      issues.push({
        row_number: rowNum,
        field: 'period',
        code: 'invalid_period',
        message: rawPeriod
          ? `Invalid billing month '${rawPeriod}' (expected YYYY-MM).`
          : 'Billing month / period is required.',
      });
    }

    const { value: parsedQty, missing: qtyMissing } = parseNumericLocal(raw.quantity);
    if (qtyMissing) {
      issues.push({
        row_number: rowNum,
        field: 'quantity',
        code: 'missing_required',
        message: 'Quantity value is required.',
      });
    } else if (parsedQty === null) {
      issues.push({
        row_number: rowNum,
        field: 'quantity',
        code: 'non_numeric',
        message: `Quantity '${raw.quantity}' is not a valid number.`,
      });
    } else if (parsedQty < 0) {
      issues.push({
        row_number: rowNum,
        field: 'quantity',
        code: 'negative_value',
        message: `Quantity cannot be negative (${parsedQty}).`,
      });
    }

    const { value: parsedCost, missing: costMissing } = parseNumericLocal(raw.cost_lkr);
    if (!costMissing) {
      if (parsedCost === null) {
        issues.push({
          row_number: rowNum,
          field: 'cost_lkr',
          code: 'non_numeric',
          message: `Cost '${raw.cost_lkr}' is not a valid number.`,
        });
      } else if (parsedCost < 0) {
        issues.push({
          row_number: rowNum,
          field: 'cost_lkr',
          code: 'negative_value',
          message: `Cost (LKR) cannot be negative (${parsedCost}).`,
        });
      }
    }

    const unit = (raw.unit || '').trim() || null;
    const property = (raw.property || '').trim() || null;

    if (normalizedPeriod && category && parsedQty !== null && parsedQty >= 0) {
      const batchKey = buildRowFingerprint(
        request.property_id,
        normalizedPeriod,
        category,
        unit,
        parsedQty,
      );
      if (seenInBatch.has(batchKey)) {
        issues.push({
          row_number: rowNum,
          field: 'row',
          code: 'duplicate_row',
          message: `Duplicate entry matching row ${seenInBatch.get(batchKey)}.`,
        });
      } else {
        seenInBatch.set(batchKey, rowNum);
      }

      if (previouslyImported.has(batchKey)) {
        issues.push({
          row_number: rowNum,
          field: 'row',
          code: 'already_imported',
          message: 'This entry was already imported previously for this property.',
        });
      }
    }

    const scope: 'Scope 1' | 'Scope 2' | 'Scope 3' =
      raw.scope === 'Scope 1' || raw.scope === 'Scope 2' || raw.scope === 'Scope 3'
        ? raw.scope
        : inferScopeLocal(category, unit || '');

    let displayValue = '—';
    if (parsedQty !== null) {
      const formatted = Number.isInteger(parsedQty)
        ? parsedQty.toLocaleString()
        : parsedQty.toLocaleString(undefined, { maximumFractionDigits: 2 });
      displayValue = unit ? `${formatted} ${unit}` : formatted;
    } else if (raw.quantity !== null && raw.quantity !== undefined && String(raw.quantity).trim()) {
      displayValue = String(raw.quantity).trim();
    }

    const validatedRow: TtvcValidatedRow = {
      row_number: rowNum,
      is_valid: issues.length === 0,
      period: normalizedPeriod || rawPeriod || '—',
      property,
      category: category || '—',
      quantity: parsedQty !== null ? Math.round(parsedQty * 10000) / 10000 : null,
      unit,
      cost_lkr: parsedCost !== null ? Math.round(parsedCost * 100) / 100 : null,
      scope,
      display_value: displayValue,
      errors: issues,
      raw_details: raw.raw_details || {},
    };

    allRows.push(validatedRow);
    if (validatedRow.is_valid) validRows.push(validatedRow);
    else invalidRows.push(validatedRow);
  }

  return {
    property_id: request.property_id,
    file_name: request.file_name,
    total_rows: allRows.length,
    valid_count: validRows.length,
    invalid_count: invalidRows.length,
    missing_columns: missingColumns,
    valid_rows: validRows,
    invalid_rows: invalidRows,
    all_rows: allRows,
  };
}

/** Validate parsed TTVC rows via backend API with automatic offline fallback. */
export async function validateTtvcRows(
  request: TtvcValidateRequest,
  isOnline: boolean = navigator.onLine,
): Promise<{ result: TtvcValidateResponse; fromBackend: boolean }> {
  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/ttvc/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (res.ok) {
        const remote: TtvcValidateResponse = await res.json();
        return { result: remote, fromBackend: true };
      }
    } catch {
      // Fallback to local validation engine
    }
  }

  return { result: validateTtvcRowsLocal(request), fromBackend: false };
}

/** Commit valid TTVC rows (skipping invalid rows) and record them in Confirmed Ledger History. */
export async function importTtvcRows(params: {
  request: TtvcImportRequest;
  isOnline: boolean;
}): Promise<TtvcImportResponse> {
  const { request, isOnline } = params;

  let outcome: TtvcImportResponse | null = null;

  if (isOnline) {
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/ttvc/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (res.ok) {
        outcome = await res.json();
      } else if (res.status === 422) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          typeof errBody?.detail === 'string'
            ? errBody.detail
            : 'No valid rows available to import.',
        );
      }
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        (err.message.includes('No valid rows') || err.message.includes('Import rejected'))
      ) {
        throw err;
      }
      // Fallback to local import below
    }
  }

  if (!outcome) {
    const localVal = validateTtvcRowsLocal(request);
    if (!request.skip_invalid && localVal.invalid_count > 0) {
      throw new Error(`Import rejected: ${localVal.invalid_count} row(s) failed validation.`);
    }
    if (localVal.valid_count === 0) {
      throw new Error('No valid rows available to import. Please fix the flagged errors.');
    }
    outcome = {
      import_job_id: `ttvc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      property_id: request.property_id,
      file_name: request.file_name,
      file_hash: request.file_hash ?? null,
      status: 'completed',
      rows_imported: localVal.valid_count,
      rows_skipped: localVal.invalid_count,
      imported_rows: localVal.valid_rows,
      skipped_rows: localVal.invalid_rows,
      error_summary: localVal.invalid_rows.flatMap((r) => r.errors),
      imported_by: request.imported_by,
      completed_at: new Date().toISOString(),
    };
  }

  // Persist fingerprints locally so subsequent offline/online checks detect already-imported rows
  const fps = loadImportedFingerprints();
  for (const row of outcome.imported_rows) {
    if (row.quantity != null) {
      fps.add(
        buildRowFingerprint(
          request.property_id,
          row.period,
          row.category,
          row.unit,
          row.quantity,
        ),
      );
    }
  }
  saveImportedFingerprints(fps);

  // Log all accepted valid rows to Confirmed Ledger History
  const fileHash =
    outcome.file_hash || (await computeSha256(`${outcome.file_name}-${outcome.completed_at}`));
  const timestamp = outcome.completed_at || new Date().toISOString();

  const ledgerEntries: LedgerEntry[] = outcome.imported_rows.map((row, idx) => ({
    id: `excel-${fileHash.slice(0, 8)}-${row.row_number}-${idx}-${Date.now()}`,
    source: 'excel_import',
    category: row.category,
    scope: row.scope,
    summaryValue: row.display_value,
    numericValue: row.quantity ?? undefined,
    unit: row.unit ?? undefined,
    periodOrDate: row.period,
    accountOrRef: row.property ? `${row.property} • ${outcome!.file_name}` : outcome!.file_name,
    submittedBy: outcome!.imported_by,
    timestamp,
    evidenceHash: fileHash,
    syncStatus: isOnline ? 'synced' : 'queued_offline',
    details: {
      ...row.raw_details,
      row_number: row.row_number,
      cost_lkr: row.cost_lkr,
      import_job_id: outcome!.import_job_id,
    },
  }));

  addLedgerEntries(ledgerEntries);
  return outcome;
}
