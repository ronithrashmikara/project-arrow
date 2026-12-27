import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Trash2,
  Loader2,
  Building2,
  ShieldCheck,
  XCircle,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { parseSpreadsheetFile, ParsedSheetData } from '../utils/spreadsheetParser';
import { computeSha256 } from '../services/ledgerStore';
import { DEFAULT_PROPERTY_ID } from '../services/waterService';
import {
  countPendingTtvcImports,
  importTtvcRows,
  syncPendingTtvcImports,
  validateTtvcRows,
} from '../services/lpgTtvcService';
import {
  TtvcImportResponse,
  TtvcRawRowInput,
  TtvcValidateResponse,
} from '../types/lpgTtvc';

interface ExcelImportProps {
  isOnline: boolean;
  propertyId?: string;
  onImported?: () => void;
}

type RowFilterMode = 'all' | 'valid' | 'invalid';

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const SUMMARY_SHEET_PATTERN =
  /\b(overview|summary|readme|instructions?|guide|cover|notes?|index|toc)\b/i;

const FLAT_CATEGORY_KEYS = ['category', 'utility', 'source', 'type', 'activity', 'item'];
const FLAT_PERIOD_KEYS = ['month', 'period', 'date', 'year'];
const FLAT_QUANTITY_KEYS = [
  'quantity', 'qty', 'usage', 'consumption', 'kwh', 'm3', 'kg', 'liters', 'litres', 'amount', 'value',
];

function inferScope(category: string, unit: string): 'Scope 1' | 'Scope 2' | 'Scope 3' {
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

function parseMonthHeader(header: string): number | null {
  const trimmed = header.trim();
  const numParen = trimmed.match(/^(\d{1,2})\s*\(\s*([a-z]{3,9})\s*\)/i);
  if (numParen) {
    const num = parseInt(numParen[1], 10);
    if (num >= 1 && num <= 12) return num;
    const byName = MONTH_NAME_TO_NUM[numParen[2].slice(0, 3).toLowerCase()];
    if (byName) return byName;
  }
  const nameOnly = trimmed.match(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i);
  if (nameOnly) {
    return MONTH_NAME_TO_NUM[nameOnly[1].toLowerCase()] || null;
  }
  return null;
}

function extractMetadataFromTopRows(topRows: string[][]): {
  propertyName?: string;
  startYear: number;
  endYear: number;
} {
  let propertyName: string | undefined;
  let startYear = 2025;
  let endYear = 2026;
  let yearFound = false;

  for (const row of topRows) {
    for (let c = 0; c < row.length; c++) {
      const cell = (row[c] || '').trim();
      if (!cell) continue;

      const inlineProp = cell.match(/^(?:property(?:\s*name)?|hotel(?:\s*name)?)\s*[:\-]\s*(.+)$/i);
      if (inlineProp && inlineProp[1].trim()) {
        propertyName = inlineProp[1].trim();
      } else if (/^(?:property(?:\s*name)?|hotel(?:\s*name)?)\s*:?$/i.test(cell)) {
        const nextVal = row.slice(c + 1).find((v) => v.trim() !== '');
        if (nextVal) propertyName = nextVal.trim();
      }

      if (!yearFound) {
        const fyRange = cell.match(/\b(20\d{2})\s*[\/\-–]\s*(20\d{2}|\d{2})\b/);
        if (fyRange) {
          startYear = parseInt(fyRange[1], 10);
          const second = fyRange[2].length === 2 ? `20${fyRange[2]}` : fyRange[2];
          endYear = parseInt(second, 10);
          yearFound = true;
        } else {
          const singleYear = cell.match(/\b(20\d{2})\b/);
          if (singleYear) {
            startYear = parseInt(singleYear[1], 10);
            endYear = startYear + 1;
            yearFound = true;
          }
        }
      }
    }
  }

  return { propertyName, startYear, endYear };
}

function tryParseTtvcMatrix(matrix: string[][]): {
  isMatrix: boolean;
  propertyName?: string;
  entries: TtvcRawRowInput[];
} {
  let headerIdx = -1;
  let catCol = -1;
  let itemCol = -1;
  let unitCol = -1;
  let monthCols: { colIdx: number; monthNum: number; label: string }[] = [];

  for (let r = 0; r < Math.min(matrix.length, 25); r++) {
    const row = matrix[r];
    let foundCat = -1;
    let foundItem = -1;
    let foundUnit = -1;
    const foundMonths: { colIdx: number; monthNum: number; label: string }[] = [];

    row.forEach((rawCell, c) => {
      const cell = rawCell.trim().toLowerCase();
      if (!cell) return;
      if (foundCat === -1 && (cell === 'category' || cell.startsWith('category'))) {
        foundCat = c;
      } else if (
        foundItem === -1 &&
        (cell.includes('item') || cell.includes('detail') || cell.includes('description'))
      ) {
        foundItem = c;
      } else if (foundUnit === -1 && (cell === 'unit' || cell === 'units' || cell === 'uom')) {
        foundUnit = c;
      } else {
        const mNum = parseMonthHeader(rawCell);
        if (mNum !== null) {
          foundMonths.push({ colIdx: c, monthNum: mNum, label: rawCell.trim() });
        }
      }
    });

    if (foundCat !== -1 && foundUnit !== -1 && foundMonths.length >= 2) {
      headerIdx = r;
      catCol = foundCat;
      itemCol = foundItem;
      unitCol = foundUnit;
      monthCols = foundMonths;
      break;
    }
  }

  if (headerIdx === -1) {
    return { isMatrix: false, entries: [] };
  }

  const { propertyName, startYear, endYear } = extractMetadataFromTopRows(
    matrix.slice(0, headerIdx),
  );

  const entries: TtvcRawRowInput[] = [];
  let lastCategory = '';

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    const rawCat = (row[catCol] || '').trim();
    const rawItem = itemCol !== -1 ? (row[itemCol] || '').trim() : '';
    const rawUnit = (row[unitCol] || '').trim();

    const firstNonEmpty = row.find((c) => c.trim() !== '') || '';
    const rowUpper = `${rawCat} ${rawItem} ${firstNonEmpty}`.toUpperCase();

    if (/^(?:ADDRESS|PHONE|TEL|EMAIL|SOURCE|PROPERTY|PREPARED|NOTES?)\s*:/i.test(firstNonEmpty)) {
      continue;
    }

    if (
      /^SUMMARY\b/i.test(rawCat) ||
      /^SUMMARY\b/i.test(rawItem) ||
      /^TOTAL\b/i.test(rawCat) ||
      /^GRAND\s*TOTAL\b/i.test(rawCat) ||
      rowUpper.includes('SUMMARY')
    ) {
      lastCategory = '';
      continue;
    }

    const hasMonthCells = monthCols.some(({ colIdx }) => {
      const val = (row[colIdx] || '').trim();
      return Boolean(val && val !== '-' && !/^n\/?a$/i.test(val) && !val.startsWith('#'));
    });

    if (!rawUnit && !hasMonthCells) {
      lastCategory = '';
      continue;
    }

    if (rawCat) {
      lastCategory = rawCat;
    }

    const effectiveCategory = rawCat || lastCategory;
    if (!effectiveCategory && !rawItem) continue;

    const combinedCategory =
      effectiveCategory && rawItem && effectiveCategory.toLowerCase() !== rawItem.toLowerCase()
        ? `${effectiveCategory} · ${rawItem}`
        : effectiveCategory || rawItem;

    const scope = inferScope(combinedCategory, rawUnit);

    for (const { colIdx, monthNum, label } of monthCols) {
      const rawCell = (row[colIdx] || '').trim();
      if (!rawCell || rawCell === '-' || /^n\/?a$/i.test(rawCell) || rawCell.startsWith('#')) {
        continue;
      }

      const year = monthNum >= 4 ? startYear : endYear;
      const period = `${year}-${String(monthNum).padStart(2, '0')}`;

      entries.push({
        row_number: r + 1,
        period,
        property: propertyName || null,
        category: combinedCategory,
        quantity: rawCell,
        unit: rawUnit || null,
        scope,
        raw_details: {
          property: propertyName || '',
          category: effectiveCategory,
          item: rawItem,
          unit: rawUnit,
          monthColumn: label,
          period,
          rawValue: rawCell,
        },
      });
    }
  }

  return { isMatrix: true, propertyName, entries };
}

function parseFlatRows(sheet: ParsedSheetData): TtvcRawRowInput[] {
  return sheet.rows.map((row, idx) => {
    const lowerMap = new Map<string, string>();
    sheet.headers.forEach((h) => lowerMap.set(h.toLowerCase(), row[h] || ''));

    const findVal = (keys: string[], excludeKeys: string[] = []): string => {
      for (const [k, v] of lowerMap.entries()) {
        if (excludeKeys.some((ex) => k.includes(ex))) continue;
        if (keys.some((needle) => k.includes(needle)) && v !== undefined) {
          if (v.trim() !== '') return v.trim();
        }
      }
      return '';
    };

    const category = findVal(FLAT_CATEGORY_KEYS);
    const period = findVal(FLAT_PERIOD_KEYS);
    const property = findVal(['property', 'hotel', 'site']) || null;
    const unit = findVal(['unit', 'uom']) || null;
    const qtyRaw =
      findVal(
        ['quantity', 'qty', 'usage', 'consumption', 'kwh', 'm3', 'kg', 'liters', 'litres', 'value'],
        ['cost', 'lkr', 'price'],
      ) || findVal(['amount'], ['cost', 'lkr']);
    const costRaw = findVal(['cost', 'lkr', 'price', 'charge']);

    return {
      row_number: idx + 2, // Row 1 is header
      period: period || null,
      property,
      category: category || null,
      quantity: qtyRaw !== '' ? qtyRaw : null,
      unit,
      cost_lkr: costRaw !== '' ? costRaw : null,
      scope: inferScope(category, unit || ''),
      raw_details: row,
    };
  });
}

function hasRequiredFlatDataHeaders(headers: string[]): boolean {
  const lowered = headers.map((h) => h.trim().toLowerCase()).filter(Boolean);
  const hasCat = lowered.some((h) => FLAT_CATEGORY_KEYS.some((k) => h.includes(k)));
  const hasPeriod = lowered.some((h) => FLAT_PERIOD_KEYS.some((k) => h.includes(k)));
  const hasQty = lowered.some((h) => FLAT_QUANTITY_KEYS.some((k) => h.includes(k)));
  return hasCat && hasPeriod && hasQty;
}

/**
 * Smart initial sheet selection for multi-tab `.xlsx` workbooks:
 * Skips cover/summary sheets (`Overview`, `Summary`, `Readme`, `Instructions`)
 * or sheets lacking data/period headers in favor of the first data-bearing tab.
 */
function pickInitialSheetIndex(sheets: ParsedSheetData[]): number {
  if (sheets.length <= 1) return 0;

  let bestIdx = 0;
  let bestScore = -1;

  sheets.forEach((sheet, idx) => {
    const isSummaryName = SUMMARY_SHEET_PATTERN.test(sheet.sheetName);
    const matrixCheck = tryParseTtvcMatrix(sheet.matrix);
    const hasMatrixData = matrixCheck.isMatrix && matrixCheck.entries.length > 0;
    const hasFlatData = sheet.rows.length > 0 && hasRequiredFlatDataHeaders(sheet.headers);
    const hasAnyRows = sheet.rows.length > 0;

    let score = 0;
    if (hasMatrixData) score += 100;
    else if (hasFlatData) score += 80;
    else if (hasAnyRows) score += 20;

    if (!isSummaryName) score += 15;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  return bestIdx;
}

export const ExcelImport: React.FC<ExcelImportProps> = ({
  isOnline,
  propertyId = DEFAULT_PROPERTY_ID,
  onImported,
}) => {
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileHash, setFileHash] = useState<string>('');
  const [workbookSheets, setWorkbookSheets] = useState<ParsedSheetData[]>([]);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState<number>(0);
  const [sheetName, setSheetName] = useState<string>('');
  const [autoSelectedFromSummary, setAutoSelectedFromSummary] = useState<string | null>(null);

  const [propertyName, setPropertyName] = useState<string | undefined>(undefined);
  const [isMatrixFormat, setIsMatrixFormat] = useState<boolean>(false);
  const [parsedHeaders, setParsedHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<TtvcRawRowInput[]>([]);
  const [validation, setValidation] = useState<TtvcValidateResponse | null>(null);
  const [rowFilter, setRowFilter] = useState<RowFilterMode>('all');

  const [submittedBy, setSubmittedBy] = useState<string>('Hotel Sustainability Rep');
  const [parsing, setParsing] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [importOutcome, setImportOutcome] = useState<TtvcImportResponse | null>(null);
  const [pendingJobsCount, setPendingJobsCount] = useState<number>(() =>
    countPendingTtvcImports(propertyId),
  );
  const [syncingPendingJobs, setSyncingPendingJobs] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshPendingJobsCount = useCallback(() => {
    setPendingJobsCount(countPendingTtvcImports(propertyId));
  }, [propertyId]);

  const handleSyncPendingJobs = useCallback(async () => {
    if (!isOnline) return;
    setSyncingPendingJobs(true);
    setError(null);
    try {
      const result = await syncPendingTtvcImports({ propertyId, isOnline: true });
      refreshPendingJobsCount();
      if (result.failed > 0 && result.errors.length > 0) {
        setError(
          `Could not sync ${result.failed} queued TTVC import ${result.failed === 1 ? 'batch' : 'batches'}: ${result.errors[0].message}`,
        );
      }
      if (result.synced > 0) {
        onImported?.();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sync pending TTVC imports.');
    } finally {
      setSyncingPendingJobs(false);
    }
  }, [propertyId, isOnline, refreshPendingJobsCount, onImported]);

  useEffect(() => {
    refreshPendingJobsCount();
  }, [refreshPendingJobsCount]);

  const displayedRows = useMemo(() => {
    if (!validation) return [];
    if (rowFilter === 'valid') return validation.valid_rows;
    if (rowFilter === 'invalid') return validation.invalid_rows;
    return validation.all_rows;
  }, [validation, rowFilter]);

  const parseAndValidateSheet = async (params: {
    sheet: ParsedSheetData;
    sheetIdx: number;
    fileName: string;
    hash: string;
  }) => {
    const { sheet, sheetIdx, fileName, hash } = params;
    setError(null);
    setImportOutcome(null);
    setValidation(null);
    setRowFilter('all');
    setSelectedSheetIndex(sheetIdx);
    setSheetName(sheet.sheetName);

    if (sheet.matrix.length < 2) {
      setIsMatrixFormat(false);
      setPropertyName(undefined);
      setParsedHeaders(sheet.headers);
      setRawRows([]);
      setError(
        `Sheet "${sheet.sheetName}" does not contain a header row and data rows. Select another worksheet tab above.`,
      );
      return;
    }

    const matrixResult = tryParseTtvcMatrix(sheet.matrix);
    let rowsToValidate: TtvcRawRowInput[] = [];
    let detectedMatrix = false;
    let detectedProperty: string | undefined;

    if (matrixResult.isMatrix) {
      if (matrixResult.entries.length === 0) {
        setIsMatrixFormat(true);
        setPropertyName(matrixResult.propertyName);
        setParsedHeaders(sheet.headers);
        setRawRows([]);
        setError(
          `Found TTVC table headers on "${sheet.sheetName}", but no non-empty monthly values were detected.`,
        );
        return;
      }
      detectedMatrix = true;
      detectedProperty = matrixResult.propertyName;
      rowsToValidate = matrixResult.entries;
    } else {
      rowsToValidate = parseFlatRows(sheet);
    }

    const { result: validationResult } = await validateTtvcRows(
      {
        property_id: propertyId,
        file_name: `${fileName} [${sheet.sheetName}]`,
        file_hash: hash,
        headers: sheet.headers,
        is_matrix_format: detectedMatrix,
        rows: rowsToValidate,
      },
      isOnline,
    );

    setIsMatrixFormat(detectedMatrix);
    setPropertyName(detectedProperty);
    setParsedHeaders(sheet.headers);
    setRawRows(rowsToValidate);
    setValidation(validationResult);
  };

  const handleFile = async (file: File) => {
    setError(null);
    setImportOutcome(null);
    setValidation(null);
    setAutoSelectedFromSummary(null);
    setRowFilter('all');
    setParsing(true);

    try {
      const [result, buffer] = await Promise.all([
        parseSpreadsheetFile(file),
        file.arrayBuffer(),
      ]);
      const hash = await computeSha256(buffer);
      const sheets = result.sheets.length > 0 ? result.sheets : [result];
      const initialIdx = pickInitialSheetIndex(sheets);
      const initialSheet = sheets[initialIdx];

      setSelectedFile(file);
      setFileHash(hash);
      setWorkbookSheets(sheets);

      if (initialIdx > 0 && sheets[0]) {
        setAutoSelectedFromSummary(
          `Skipped cover/summary tab "${sheets[0].sheetName}" and selected "${initialSheet.sheetName}".`,
        );
      }

      await parseAndValidateSheet({
        sheet: initialSheet,
        sheetIdx: initialIdx,
        fileName: file.name,
        hash,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not read spreadsheet file.');
      setSelectedFile(null);
      setWorkbookSheets([]);
      setRawRows([]);
      setValidation(null);
    } finally {
      setParsing(false);
    }
  };

  const handleSheetChange = async (nextIndex: number) => {
    const nextSheet = workbookSheets[nextIndex];
    if (!nextSheet || !selectedFile) return;

    setAutoSelectedFromSummary(null);
    setParsing(true);
    try {
      await parseAndValidateSheet({
        sheet: nextSheet,
        sheetIdx: nextIndex,
        fileName: selectedFile.name,
        hash: fileHash,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to validate selected worksheet.');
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
    setFileHash('');
    setWorkbookSheets([]);
    setSelectedSheetIndex(0);
    setSheetName('');
    setAutoSelectedFromSummary(null);
    setRawRows([]);
    setParsedHeaders([]);
    setValidation(null);
    setPropertyName(undefined);
    setIsMatrixFormat(false);
    setRowFilter('all');
    setError(null);
    setImportOutcome(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmImport = async () => {
    if (!validation || validation.valid_count === 0 || !selectedFile) return;
    if (!submittedBy.trim()) {
      setError('Please enter your name or staff ID before importing.');
      return;
    }

    setImporting(true);
    setError(null);

    try {
      const fileLabel =
        workbookSheets.length > 1 ? `${selectedFile.name} [${sheetName}]` : selectedFile.name;

      const outcome = await importTtvcRows({
        request: {
          property_id: propertyId,
          file_name: fileLabel,
          file_hash: fileHash || null,
          imported_by: submittedBy.trim(),
          headers: parsedHeaders,
          is_matrix_format: isMatrixFormat,
          skip_invalid: true,
          rows: rawRows,
        },
        isOnline,
        pendingJobId:
          importOutcome?.status === 'pending' ? importOutcome.import_job_id : undefined,
      });

      setImportOutcome(outcome);
      refreshPendingJobsCount();
      onImported?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to import rows into ledger.');
    } finally {
      setImporting(false);
    }
  };

  const showPropertyColumn = Boolean(
    propertyName || validation?.all_rows.some((r) => Boolean(r.property)),
  );
  const showCostColumn = Boolean(validation?.all_rows.some((r) => r.cost_lkr != null));

  return (
    <div className="bg-brand-forest-deep border border-brand-teal-mountain/40 rounded-2xl p-6 shadow-2xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-5 border-b border-brand-teal-mountain/30 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-emerald-electric shadow-glow-emerald" />
            <h2 className="text-xl font-semibold text-brand-white tracking-wide">
              TTVC Excel Workbook Import
            </h2>
          </div>
          <p className="text-xs text-brand-seaglass/70 mt-1">
            Upload TTVC Resource Efficiency workbooks (.xlsx or .csv) to validate every row, switch between sheets if needed, and import clean entries into Confirmed Ledger History.
          </p>
        </div>

        {selectedFile && (
          <button
            type="button"
            onClick={clearFile}
            className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-brand-teal-mountain/60 text-xs text-brand-seaglass hover:text-brand-white hover:bg-brand-forest-shadow transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear File</span>
          </button>
        )}
      </div>

      {/* Pending Queued TTVC Batches Banner */}
      {pendingJobsCount > 0 && (
        <div className="p-3.5 rounded-xl bg-brand-forest-shadow/80 border border-brand-gold-sunset/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-brand-gold-sunset">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              {pendingJobsCount} queued TTVC import{' '}
              {pendingJobsCount === 1 ? 'batch is' : 'batches are'} awaiting server confirmation.
            </span>
          </div>
          <button
            type="button"
            disabled={!isOnline || syncingPendingJobs}
            onClick={handleSyncPendingJobs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-emerald-electric text-brand-midnight hover:bg-brand-emerald-fresh disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingPendingJobs ? 'animate-spin' : ''}`} />
            <span>{syncingPendingJobs ? 'Syncing…' : 'Sync Pending Batches'}</span>
          </button>
        </div>
      )}

      {/* Upload Dropzone */}
      {!selectedFile && (
        <div
          onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragLeave={(e) => { e.preventDefault(); setDragActive(false); }}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all flex flex-col items-center justify-center ${
            dragActive
              ? 'border-brand-emerald-electric bg-brand-teal-atmospheric/40'
              : 'border-brand-teal-mountain/60 bg-brand-midnight/60 hover:border-brand-emerald-fresh/50 hover:bg-brand-midnight/80'
          }`}
        >
          <div className="w-14 h-14 rounded-2xl bg-brand-forest-shadow border border-brand-teal-mountain/50 flex items-center justify-center mb-4">
            {parsing ? (
              <Loader2 className="w-7 h-7 text-brand-emerald-electric animate-spin" />
            ) : (
              <FileSpreadsheet className="w-7 h-7 text-brand-emerald-fresh" />
            )}
          </div>
          <h3 className="text-base font-semibold text-brand-white">
            Drop your TTVC workbook here, or{' '}
            <span className="text-brand-emerald-electric underline underline-offset-4">browse</span>
          </h3>
          <p className="text-xs text-brand-seaglass/60 mt-2 max-w-md">
            Automatically detects multi-sheet workbooks, TTVC Resource Efficiency matrices, and standard CSV/XLSX tables, checking billing months, numeric values, and duplicates before import.
          </p>
          <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-teal-atmospheric/80 border border-brand-teal-mountain text-xs font-medium text-brand-white">
            <Upload className="w-4 h-4 text-brand-emerald-electric" />
            <span>Select Spreadsheet File</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
          />
        </div>
      )}

      {/* Loaded Workbook File Bar (with Multi-Sheet Selector) */}
      {selectedFile && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 text-brand-white font-medium">
              <FileSpreadsheet className="w-4 h-4 text-brand-emerald-electric" />
              <span>{selectedFile.name}</span>

              {workbookSheets.length > 1 ? (
                <div className="inline-flex items-center gap-1.5 pl-2 border-l border-brand-teal-mountain/50">
                  <Layers className="w-3.5 h-3.5 text-brand-emerald-mint" />
                  <label
                    htmlFor="ttvc-sheet-selector"
                    className="text-brand-seaglass/80 whitespace-nowrap"
                  >
                    Sheet:
                  </label>
                  <select
                    id="ttvc-sheet-selector"
                    value={selectedSheetIndex}
                    onChange={(e) => handleSheetChange(Number(e.target.value))}
                    disabled={parsing || importing}
                    className="px-2.5 py-1 rounded-lg bg-brand-midnight border border-brand-teal-mountain/70 text-xs text-brand-emerald-mint font-semibold focus:outline-none focus:border-brand-emerald-electric disabled:opacity-50"
                  >
                    {workbookSheets.map((s, idx) => (
                      <option key={`${s.sheetName}-${idx}`} value={idx}>
                        {s.sheetName} ({Math.max(0, s.matrix.length - 1)} rows)
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="text-brand-seaglass/60">• Sheet: {sheetName}</span>
              )}

              {propertyName && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-teal-atmospheric/80 border border-brand-teal-mountain text-brand-emerald-mint">
                  <Building2 className="w-3 h-3" />
                  {propertyName}
                </span>
              )}
              {isMatrixFormat && (
                <span className="px-2 py-0.5 rounded-full bg-brand-forest-deep border border-brand-teal-mountain/60 text-[11px] text-brand-seaglass">
                  TTVC Multi-Month Matrix
                </span>
              )}
            </div>

            {validation && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-emerald-electric/15 border border-brand-emerald-electric/40 text-brand-emerald-mint font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {validation.valid_count} valid
                </span>
                {validation.invalid_count > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-gold-sunset/15 border border-brand-gold-sunset/50 text-brand-gold-sunset font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {validation.invalid_count} flagged
                  </span>
                )}
              </div>
            )}
          </div>

          {autoSelectedFromSummary && (
            <div className="p-3 rounded-xl bg-brand-teal-atmospheric/40 border border-brand-teal-mountain/60 text-brand-seaglass text-xs flex items-center gap-2">
              <Layers className="w-4 h-4 text-brand-emerald-mint flex-shrink-0" />
              <span>
                {autoSelectedFromSummary} You can switch tabs anytime using the Sheet selector above.
              </span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {parsing && selectedFile && (
        <div className="p-6 rounded-xl bg-brand-midnight/60 border border-brand-teal-mountain/40 flex items-center justify-center gap-2.5 text-xs text-brand-seaglass">
          <Loader2 className="w-4 h-4 text-brand-emerald-electric animate-spin" />
          <span>Parsing and validating worksheet &ldquo;{sheetName}&rdquo;...</span>
        </div>
      )}

      {/* Validated Preview Section */}
      {validation && !parsing && (
        <div className="space-y-4">
          {/* Missing Columns Warning */}
          {validation.missing_columns.length > 0 && (
            <div className="p-4 rounded-xl bg-brand-copper-warm/15 border border-brand-gold-sunset/60 text-xs space-y-1">
              <div className="flex items-center gap-2 font-bold text-brand-gold-sunset">
                <XCircle className="w-4 h-4 flex-shrink-0" />
                <span>Missing Required Spreadsheet Columns</span>
              </div>
              <p className="text-brand-seaglass">
                Could not find required column header(s) on sheet &ldquo;{sheetName}&rdquo;:{' '}
                <strong className="text-brand-white">
                  {validation.missing_columns.join(', ')}
                </strong>
                .{' '}
                {workbookSheets.length > 1
                  ? 'Try selecting a different data tab from the Sheet selector above, or check your file headers.'
                  : 'Please check the file headers and re-upload.'}
              </p>
            </div>
          )}

          {/* Flagged Row Errors Summary */}
          {validation.invalid_count > 0 && (
            <div className="p-4 rounded-xl bg-brand-gold-sunset/10 border border-brand-gold-sunset/40 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-brand-gold-sunset">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span>
                    {validation.invalid_count} row{validation.invalid_count === 1 ? '' : 's'} failed validation and will be skipped
                  </span>
                </div>
                <span className="text-[11px] text-brand-seaglass/80">
                  {validation.valid_count} valid row{validation.valid_count === 1 ? '' : 's'} can still be imported
                </span>
              </div>

              <ul className="space-y-1 max-h-32 overflow-y-auto text-[11px] text-brand-seaglass pr-1">
                {validation.invalid_rows.slice(0, 12).map((badRow, idx) => (
                  <li key={`${badRow.row_number}-${idx}`} className="flex items-start gap-2">
                    <span className="font-mono font-bold text-brand-gold-sunset whitespace-nowrap">
                      Row {badRow.row_number}:
                    </span>
                    <span>{badRow.errors.map((e) => e.message).join(' • ')}</span>
                  </li>
                ))}
                {validation.invalid_rows.length > 12 && (
                  <li className="text-brand-seaglass/60 italic">
                    + {validation.invalid_rows.length - 12} more flagged row(s) shown in the table below.
                  </li>
                )}
              </ul>
            </div>
          )}

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `All Rows (${validation.total_rows})` },
                  { id: 'valid', label: `Valid (${validation.valid_count})` },
                  { id: 'invalid', label: `Issues (${validation.invalid_count})` },
                ] as { id: RowFilterMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRowFilter(opt.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
                    rowFilter === opt.id
                      ? 'bg-brand-emerald-electric text-brand-midnight border-brand-emerald-electric'
                      : 'bg-brand-forest-shadow/70 text-brand-seaglass border-brand-teal-mountain/50 hover:text-brand-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-brand-seaglass/60">
              Showing {Math.min(displayedRows.length, 80)} of {displayedRows.length} rows
            </span>
          </div>

          {/* Preview Table */}
          <div className="overflow-x-auto rounded-xl border border-brand-teal-mountain/50 bg-brand-midnight/80 max-h-80">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-brand-forest-shadow text-brand-seaglass border-b border-brand-teal-mountain/50">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-[11px] text-brand-seaglass/70 whitespace-nowrap">
                    Row
                  </th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Period</th>
                  {showPropertyColumn && (
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Property</th>
                  )}
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Category</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Value</th>
                  {showCostColumn && (
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Cost (LKR)</th>
                  )}
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-teal-mountain/25">
                {displayedRows.slice(0, 80).map((row, idx) => (
                  <tr
                    key={`${row.row_number}-${idx}`}
                    className={`transition-colors ${
                      row.is_valid
                        ? 'hover:bg-brand-forest-shadow/40'
                        : 'bg-brand-copper-warm/10 hover:bg-brand-copper-warm/15'
                    }`}
                  >
                    <td className="py-2 px-3 text-brand-seaglass/60 font-mono whitespace-nowrap">
                      #{row.row_number}
                    </td>

                    <td className="py-2 px-3">
                      {row.is_valid ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-emerald-electric/15 border border-brand-emerald-electric/40 text-brand-emerald-mint">
                          <CheckCircle2 className="w-3 h-3" />
                          Valid
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-gold-sunset/20 border border-brand-gold-sunset/60 text-brand-gold-sunset">
                            <AlertTriangle className="w-3 h-3" />
                            Skipped
                          </span>
                          <div className="text-[10px] text-brand-gold-sunset/90 max-w-xs">
                            {row.errors.map((e) => e.message).join(' • ')}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-2 px-3 text-brand-emerald-mint font-mono whitespace-nowrap">
                      {row.period}
                    </td>

                    {showPropertyColumn && (
                      <td className="py-2 px-3 text-brand-seaglass whitespace-nowrap">
                        {row.property || propertyName || '—'}
                      </td>
                    )}

                    <td className="py-2 px-3 text-brand-white font-medium whitespace-nowrap">
                      {row.category}
                    </td>

                    <td
                      className={`py-2 px-3 font-semibold whitespace-nowrap ${
                        row.is_valid ? 'text-brand-emerald-electric' : 'text-brand-gold-sunset'
                      }`}
                    >
                      {row.display_value}
                    </td>

                    {showCostColumn && (
                      <td className="py-2 px-3 font-mono text-brand-seaglass whitespace-nowrap">
                        {row.cost_lkr != null ? `Rs. ${row.cost_lkr.toLocaleString()}` : '—'}
                      </td>
                    )}

                    <td className="py-2 px-3 text-brand-seaglass/80 whitespace-nowrap">
                      {row.scope}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {displayedRows.length > 80 && (
            <p className="text-[11px] text-brand-seaglass/60">
              Showing first 80 rows. All {validation.valid_count} valid entries will be imported upon confirmation.
            </p>
          )}

          {importOutcome && importOutcome.status === 'pending' && (
            <div className="p-3.5 rounded-xl bg-brand-gold-sunset/10 border border-brand-gold-sunset/40 text-brand-gold-sunset text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>
                Queued <strong>{importOutcome.rows_imported}</strong> valid entries from &ldquo;{sheetName}&rdquo; as <strong>pending</strong> while offline or unreachable. Retry once reconnected to confirm into Confirmed Ledger History.
              </span>
            </div>
          )}

          {importOutcome && importOutcome.status !== 'pending' && (
            <div className="p-3.5 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 text-brand-emerald-mint text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
              <span>
                Successfully imported <strong>{importOutcome.rows_imported}</strong> valid entries from &ldquo;{sheetName}&rdquo; into Confirmed Ledger History
                {importOutcome.rows_skipped > 0
                  ? ` (skipped ${importOutcome.rows_skipped} invalid row${importOutcome.rows_skipped === 1 ? '' : 's'}).`
                  : '.'}
              </span>
            </div>
          )}

          {/* Footer Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-brand-teal-mountain/30">
            <div className="flex items-center gap-2">
              <label className="text-xs text-brand-seaglass whitespace-nowrap">Imported By:</label>
              <input
                type="text"
                value={submittedBy}
                onChange={(e) => setSubmittedBy(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-brand-midnight border border-brand-teal-mountain/60 text-xs text-brand-white focus:outline-none focus:border-brand-emerald-electric"
              />
            </div>

            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={
                importing ||
                (importOutcome !== null && importOutcome.status !== 'pending') ||
                validation.valid_count === 0
              }
              className="flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Importing Valid Entries...</span>
                </>
              ) : importOutcome !== null && importOutcome.status !== 'pending' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Imported to Ledger</span>
                </>
              ) : validation.valid_count === 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>No Valid Rows to Import</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {importOutcome?.status === 'pending' ? 'Retry Import' : 'Confirm & Import'}{' '}
                    {validation.valid_count} Valid{' '}
                    {validation.valid_count === 1 ? 'Entry' : 'Entries'}
                    {validation.invalid_count > 0
                      ? ` (Skip ${validation.invalid_count} Invalid)`
                      : ''}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
