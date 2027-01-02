import { DocumentType } from '../types/ocr';

export type LedgerSource = 'ocr_bill' | 'manual_entry' | 'excel_import';

export interface LedgerEntry {
  id: string;
  source: LedgerSource;
  category: string;
  scope: 'Scope 1' | 'Scope 2' | 'Scope 3';
  summaryValue: string;
  numericValue?: number;
  unit?: string;
  periodOrDate: string;
  accountOrRef?: string;
  submittedBy: string;
  timestamp: string;
  evidenceHash: string;
  syncStatus: 'synced' | 'queued_offline';
  details: Record<string, any>;
}

const LEDGER_STORAGE_KEY = 'project_arrow_confirmed_ledger_v1';

/** Typed storage error surfaced when ledger persistence fails (e.g., QuotaExceededError). */
export class LedgerStorageError extends Error {
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'LedgerStorageError';
    this.cause = cause;
  }
}

const listeners = new Set<(entries: LedgerEntry[]) => void>();

function notifyListeners(entries: LedgerEntry[]) {
  listeners.forEach((cb) => cb(entries));
}

/** True for Confirmed Ledger entries managed by LPG/TTVC ack-based sync engines. */
export function isLpgTtvcLedgerEntry(entry: LedgerEntry): boolean {
  return (
    entry.id.startsWith('lpg-') ||
    entry.source === 'excel_import' ||
    entry.details?.managed_sync === 'lpg' ||
    entry.details?.managed_sync === 'ttvc' ||
    typeof entry.details?.cylinder_size_kg === 'number'
  );
}

/** True for Confirmed Ledger entries managed by Scope 3's explicit ack-based sync engine. */
export function isScope3LedgerEntry(entry: LedgerEntry): boolean {
  return (
    entry.id.startsWith('scope3-') ||
    Boolean(entry.details && typeof entry.details.scope3_category === 'string') ||
    entry.details?.managed_sync === 'scope3'
  );
}

/** Read all confirmed ledger entries from localStorage (newest first). */
export function getLedgerEntries(): LedgerEntry[] {
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLedgerEntries(entries: LedgerEntry[], throwOnStorageError = false): void {
  try {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(entries));
  } catch (err: unknown) {
    if (throwOnStorageError) {
      throw new LedgerStorageError(
        'Unable to persist Confirmed Ledger entry to local browser storage (storage quota may be exceeded).',
        err,
      );
    }
    return;
  }
  notifyListeners(entries);
}

/** Subscribe to live updates of the confirmed ledger. */
export function subscribeToLedger(callback: (entries: LedgerEntry[]) => void): () => void {
  listeners.add(callback);
  callback(getLedgerEntries());
  return () => {
    listeners.delete(callback);
  };
}

/** Compute SHA-256 hex digest using Web Crypto API. */
export async function computeSha256(input: string | ArrayBuffer): Promise<string> {
  try {
    const data =
      typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // Fallback deterministic hex string if SubtleCrypto is unavailable
    const str = typeof input === 'string' ? input : String(input.byteLength);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(16).padStart(64, '0');
  }
}

/** Append a single confirmed entry to the ledger. */
export function addLedgerEntry(
  entry: LedgerEntry,
  options?: { throwOnStorageError?: boolean },
): LedgerEntry[] {
  const existing = getLedgerEntries();
  const updated = [entry, ...existing];
  saveLedgerEntries(updated, Boolean(options?.throwOnStorageError));
  return updated;
}

/** Append multiple entries (e.g. from TTVC Excel import) to the ledger. */
export function addLedgerEntries(
  entries: LedgerEntry[],
  options?: { throwOnStorageError?: boolean },
): LedgerEntry[] {
  const existing = getLedgerEntries();
  const updated = [...entries, ...existing];
  saveLedgerEntries(updated, Boolean(options?.throwOnStorageError));
  return updated;
}

/** Clear all confirmed ledger entries from localStorage. */
export function clearLedgerEntries(): void {
  saveLedgerEntries([]);
}

/**
 * Mark non-Scope-3 and non-LPG/TTVC offline-queued manual entries as synced when connectivity returns.
 * Scope 3, LPG, and TTVC entries are strictly excluded here and may ONLY transition to `synced`
 * via server-acknowledged replay (`markScope3LedgerEntrySynced`, `markLpgLedgerEntrySynced`, or `importTtvcRows`).
 */
export function syncOfflineManualEntries(): number {
  const existing = getLedgerEntries();
  let syncedCount = 0;
  const updated = existing.map((item) => {
    if (
      item.syncStatus === 'queued_offline' &&
      !isScope3LedgerEntry(item) &&
      !isLpgTtvcLedgerEntry(item)
    ) {
      syncedCount += 1;
      return { ...item, syncStatus: 'synced' as const };
    }
    return item;
  });
  if (syncedCount > 0) {
    saveLedgerEntries(updated);
  }
  return syncedCount;
}

/**
 * Transition a correlated LPG ledger row from `queued_offline` to `synced`
 * ONLY after a verified 2xx backend acknowledgement. Idempotent and never creates duplicates.
 */
export function markLpgLedgerEntrySynced(params: {
  clientEntryId: string;
  serverEntryId?: string;
  syncedAt?: string;
  evidenceHash?: string;
  throwOnStorageError?: boolean;
}): boolean {
  const { clientEntryId, serverEntryId, syncedAt, evidenceHash, throwOnStorageError } = params;
  const existing = getLedgerEntries();
  let matched = false;
  let mutated = false;

  const updated = existing.map((item) => {
    if (matched) return item;

    const isMatch =
      item.id === `lpg-${clientEntryId}` ||
      item.details?.lpg_client_id === clientEntryId ||
      (serverEntryId != null &&
        (item.id === `lpg-${serverEntryId}` || item.details?.server_entry_id === serverEntryId));

    if (!isMatch) return item;
    matched = true;

    if (
      item.syncStatus === 'synced' &&
      (!serverEntryId || item.details?.server_entry_id === serverEntryId)
    ) {
      return item;
    }

    mutated = true;
    return {
      ...item,
      syncStatus: 'synced' as const,
      timestamp: syncedAt || item.timestamp,
      evidenceHash: evidenceHash || item.evidenceHash,
      details: {
        ...item.details,
        managed_sync: 'lpg',
        lpg_client_id: clientEntryId,
        server_entry_id: serverEntryId ?? item.details?.server_entry_id,
      },
    };
  });

  if (mutated) {
    saveLedgerEntries(updated, Boolean(throwOnStorageError));
  }

  return mutated;
}

/**
 * Transition a correlated Scope 3 ledger row from `queued_offline` to `synced`
 * ONLY after a verified 2xx backend acknowledgement. Idempotent and never creates duplicates.
 */
export function markScope3LedgerEntrySynced(params: {
  clientEntryId: string;
  serverEntryId?: string;
  syncedAt?: string;
  evidenceHash?: string;
  throwOnStorageError?: boolean;
}): boolean {
  const { clientEntryId, serverEntryId, syncedAt, evidenceHash, throwOnStorageError } = params;
  const existing = getLedgerEntries();
  let matched = false;
  let mutated = false;

  const updated = existing.map((item) => {
    if (matched) return item;

    const isMatch =
      item.id === `scope3-${clientEntryId}` ||
      item.details?.scope3_client_id === clientEntryId ||
      (serverEntryId != null &&
        (item.id === `scope3-${serverEntryId}` || item.details?.server_entry_id === serverEntryId));

    if (!isMatch) return item;
    matched = true;

    if (
      item.syncStatus === 'synced' &&
      (!serverEntryId || item.details?.server_entry_id === serverEntryId)
    ) {
      return item;
    }

    mutated = true;
    return {
      ...item,
      syncStatus: 'synced' as const,
      timestamp: syncedAt || item.timestamp,
      evidenceHash: evidenceHash || item.evidenceHash,
      details: {
        ...item.details,
        managed_sync: 'scope3',
        scope3_client_id: clientEntryId,
        server_entry_id: serverEntryId ?? item.details?.server_entry_id,
      },
    };
  });

  if (mutated) {
    saveLedgerEntries(updated, Boolean(throwOnStorageError));
  }

  return mutated;
}

/** Helper to derive GHG scope and primary metric from an OCR confirmed bill. */
export function buildOcrLedgerEntry(params: {
  documentId: string;
  documentType: DocumentType;
  verifiedFields: Record<string, any>;
  confirmedBy: string;
  confirmedAt: string;
}): LedgerEntry {
  const { documentId, documentType, verifiedFields, confirmedBy, confirmedAt } = params;

  const scopeMap: Record<DocumentType, 'Scope 1' | 'Scope 2' | 'Scope 3'> = {
    electricity_bill: 'Scope 2',
    water_bill: 'Scope 3',
    lpg_receipt: 'Scope 1',
    generator_fuel: 'Scope 1',
    meter_reading: 'Scope 2',
    general_expense: 'Scope 3',
  };

  const labelMap: Record<DocumentType, string> = {
    electricity_bill: 'Electricity Bill (CEB / LECO)',
    water_bill: 'Water Bill (NWSDB)',
    lpg_receipt: 'LPG Gas Receipt',
    generator_fuel: 'Generator / Transport Fuel',
    meter_reading: 'Meter Reading',
    general_expense: 'General Expense',
  };

  let summaryValue = '—';
  let numericValue: number | undefined;
  let unit: string | undefined;

  if (verifiedFields.units_kwh != null) {
    numericValue = Number(verifiedFields.units_kwh);
    unit = 'kWh';
    summaryValue = `${numericValue.toLocaleString()} kWh`;
  } else if (verifiedFields.units_m3 != null) {
    numericValue = Number(verifiedFields.units_m3);
    unit = 'm³';
    summaryValue = `${numericValue.toLocaleString()} m³`;
  } else if (verifiedFields.quantity_kg_or_liters != null) {
    numericValue = Number(verifiedFields.quantity_kg_or_liters);
    unit = documentType === 'lpg_receipt' ? 'kg' : 'L';
    summaryValue = `${numericValue.toLocaleString()} ${unit}`;
  } else if (verifiedFields.total_amount != null) {
    numericValue = Number(verifiedFields.total_amount);
    unit = 'LKR';
    summaryValue = `Rs. ${numericValue.toLocaleString()}`;
  }

  return {
    id: `ocr-${documentId.slice(0, 12)}-${Date.now()}`,
    source: 'ocr_bill',
    category: labelMap[documentType] || documentType,
    scope: scopeMap[documentType] || 'Scope 2',
    summaryValue,
    numericValue,
    unit,
    periodOrDate: String(verifiedFields.billing_period || confirmedAt.slice(0, 10)),
    accountOrRef: verifiedFields.account_number ? String(verifiedFields.account_number) : undefined,
    submittedBy: confirmedBy,
    timestamp: confirmedAt,
    evidenceHash: documentId,
    syncStatus: 'synced',
    details: verifiedFields,
  };
}
