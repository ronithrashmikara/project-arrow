import {
  DocumentType,
  DraftExtractionResult,
  HumanConfirmationRequest,
  HumanConfirmationResponse,
  QueuedBill,
} from '../types/ocr';
import type { LedgerEntry } from './ledgerStore';

/**
 * Segregated service & repository contracts (ISP + DIP).
 * Components and hooks depend on the narrowest interface they actually use,
 * making browser I/O, IndexedDB, localStorage, and HTTP APIs substitutable (LSP).
 */

export interface HealthCheckService {
  checkBackendHealth(): Promise<{ online: boolean; details?: unknown }>;
}

export interface OcrExtractionService {
  extractBill(
    file: Blob | File,
    documentType?: DocumentType,
    fileName?: string,
  ): Promise<DraftExtractionResult>;
}

export interface OcrConfirmationService {
  confirmDraft(
    draftId: string,
    request: HumanConfirmationRequest,
  ): Promise<HumanConfirmationResponse>;
}

export interface OcrApiService
  extends HealthCheckService,
    OcrExtractionService,
    OcrConfirmationService {}

export interface OfflineQueueReader {
  subscribe(callback: (queue: QueuedBill[]) => void): () => void;
  getAll(): Promise<QueuedBill[]>;
}

export interface OfflineQueueWriter {
  enqueue(blob: Blob, fileName: string, documentType: DocumentType): Promise<QueuedBill>;
  remove(id: string): Promise<void>;
  update(item: QueuedBill): Promise<void>;
}

export interface OfflineQueueSyncer {
  sync(
    onBillSuccess?: (bill: QueuedBill, draft: DraftExtractionResult) => void,
  ): Promise<{ synced: number; failed: number }>;
}

export interface OfflineQueueRepository
  extends OfflineQueueReader,
    OfflineQueueWriter,
    OfflineQueueSyncer {}

export interface LedgerReader {
  subscribe(callback: (entries: LedgerEntry[]) => void): () => void;
  getAll(): LedgerEntry[];
}

export interface LedgerWriter {
  add(entry: LedgerEntry): LedgerEntry[];
  addMany(entries: LedgerEntry[]): LedgerEntry[];
  syncOfflineEntries(): number;
}

export interface LedgerClearer {
  clear(): void;
}

export interface LedgerRepository extends LedgerReader, LedgerWriter, LedgerClearer {}
