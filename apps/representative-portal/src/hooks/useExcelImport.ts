import React, { useState, useRef } from 'react';
import { parseSpreadsheetFile, ParsedSpreadsheet } from '../utils/spreadsheetParser';
import {
  buildExcelLedgerEntries,
  NormalizedImportRow,
  normalizeSpreadsheet,
} from '../utils/ttvcParser';
import { computeSha256, ledgerRepository } from '../services/ledgerStore';
import type { LedgerWriter } from '../services/contracts';

interface UseExcelImportOptions {
  isOnline: boolean;
  onImported?: () => void;
  ledgerWriter?: Pick<LedgerWriter, 'addMany'>;
  parseFile?: (file: File) => Promise<ParsedSpreadsheet>;
}

/**
 * Manages TTVC Excel/CSV file upload, matrix/flat normalization,
 * preview state, SHA-256 hashing, and batch ledger import.
 */
export function useExcelImport({
  isOnline,
  onImported,
  ledgerWriter = ledgerRepository,
  parseFile = parseSpreadsheetFile,
}: UseExcelImportOptions) {
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sheetName, setSheetName] = useState<string>('');
  const [propertyName, setPropertyName] = useState<string | undefined>(undefined);
  const [isMatrixFormat, setIsMatrixFormat] = useState<boolean>(false);
  const [normalizedRows, setNormalizedRows] = useState<NormalizedImportRow[]>([]);
  const [submittedBy, setSubmittedBy] = useState<string>('Hotel Sustainability Rep');
  const [parsing, setParsing] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [importedCount, setImportedCount] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    setError(null);
    setImportedCount(null);
    setParsing(true);
    try {
      const parsed = await parseFile(file);
      const normalized = normalizeSpreadsheet(parsed);
      setIsMatrixFormat(normalized.isMatrixFormat);
      setPropertyName(normalized.propertyName);
      setNormalizedRows(normalized.entries);
      setSelectedFile(file);
      setSheetName(parsed.sheetName);
    } catch (err: any) {
      setError(err?.message || 'Could not read spreadsheet file.');
      setSelectedFile(null);
      setNormalizedRows([]);
    } finally {
      setParsing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const clearFile = () => {
    setSelectedFile(null);
    setNormalizedRows([]);
    setPropertyName(undefined);
    setIsMatrixFormat(false);
    setError(null);
    setImportedCount(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmImport = async () => {
    if (normalizedRows.length === 0 || !selectedFile) return;
    if (!submittedBy.trim()) {
      setError('Please enter your name or staff ID before importing.');
      return;
    }

    setImporting(true);
    setError(null);

    try {
      const fileBuffer = await selectedFile.arrayBuffer();
      const fileHash = await computeSha256(fileBuffer);
      const timestamp = new Date().toISOString();

      const entries = buildExcelLedgerEntries({
        rows: normalizedRows,
        fileName: selectedFile.name,
        fileHash,
        submittedBy,
        timestamp,
        isOnline,
      });

      ledgerWriter.addMany(entries);
      setImportedCount(entries.length);
      onImported?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to import rows into ledger.');
    } finally {
      setImporting(false);
    }
  };

  return {
    dragActive,
    setDragActive,
    selectedFile,
    sheetName,
    propertyName,
    isMatrixFormat,
    normalizedRows,
    submittedBy,
    setSubmittedBy,
    parsing,
    importing,
    error,
    importedCount,
    fileInputRef,
    handleFile,
    handleDrop,
    clearFile,
    handleConfirmImport,
  };
}
