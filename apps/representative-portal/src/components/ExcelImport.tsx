import React, { useState, useRef } from 'react';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Loader2,
  Building2,
} from 'lucide-react';
import { parseSpreadsheetFile, ParsedSpreadsheet } from '../utils/spreadsheetParser';
import { addLedgerEntries, computeSha256, LedgerEntry } from '../services/ledgerStore';

interface ExcelImportProps {
  isOnline: boolean;
  onImported?: () => void;
}

interface NormalizedImportRow {
  period: string;
  property?: string;
  category: string;
  value: string;
  numericValue?: number;
  unit?: string;
  scope: 'Scope 1' | 'Scope 2' | 'Scope 3';
  rawDetails: Record<string, string>;
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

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
  // Match "4 (Apr)", "12 (Dec)", "1 (Jan)"
  const numParen = trimmed.match(/^(\d{1,2})\s*\(\s*([a-z]{3,9})\s*\)/i);
  if (numParen) {
    const num = parseInt(numParen[1], 10);
    if (num >= 1 && num <= 12) return num;
    const byName = MONTH_NAME_TO_NUM[numParen[2].slice(0, 3).toLowerCase()];
    if (byName) return byName;
  }
  // Match standalone month name like "Apr", "May 2025", "April"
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

      // Property Name detection: "Property Name: Luna Laguna" or adjacent cell
      const inlineProp = cell.match(/^(?:property(?:\s*name)?|hotel(?:\s*name)?)\s*[:\-]\s*(.+)$/i);
      if (inlineProp && inlineProp[1].trim()) {
        propertyName = inlineProp[1].trim();
      } else if (/^(?:property(?:\s*name)?|hotel(?:\s*name)?)\s*:?$/i.test(cell)) {
        const nextVal = row.slice(c + 1).find((v) => v.trim() !== '');
        if (nextVal) propertyName = nextVal.trim();
      }

      // Financial year detection: "2025/2026", "2025-2026", "FY 2025/26"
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
  entries: NormalizedImportRow[];
} {
  // Find the header row containing Category, Item/Detail, Unit, and month columns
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

  const entries: NormalizedImportRow[] = [];
  let lastCategory = '';

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    const rawCat = (row[catCol] || '').trim();
    const rawItem = itemCol !== -1 ? (row[itemCol] || '').trim() : '';
    const rawUnit = (row[unitCol] || '').trim();

    const firstNonEmpty = row.find((c) => c.trim() !== '') || '';
    const rowUpper = `${rawCat} ${rawItem} ${firstNonEmpty}`.toUpperCase();

    // Skip metadata rows
    if (/^(?:ADDRESS|PHONE|TEL|EMAIL|SOURCE|PROPERTY|PREPARED|NOTES?)\s*:/i.test(firstNonEmpty)) {
      continue;
    }

    // Skip Summary / Total rows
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

    // Check if any month column has a valid numeric value
    const hasMonthValues = monthCols.some(({ colIdx }) => {
      const val = (row[colIdx] || '').trim();
      if (!val || val === '-' || /^n\/?a$/i.test(val) || val.startsWith('#')) return false;
      return Number.isFinite(parseFloat(val.replace(/,/g, '')));
    });

    // Skip section dividers (e.g., ENERGY CONSUMPTION) or rows with no unit and no month values
    if (!rawUnit && !hasMonthValues) {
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

      const cleanedNum = parseFloat(rawCell.replace(/,/g, ''));
      if (!Number.isFinite(cleanedNum)) continue;

      const year = monthNum >= 4 ? startYear : endYear;
      const period = `${year}-${String(monthNum).padStart(2, '0')}`;
      const formattedNum = Number.isInteger(cleanedNum)
        ? String(cleanedNum)
        : cleanedNum.toLocaleString(undefined, { maximumFractionDigits: 2 });

      const displayValue = rawUnit ? `${formattedNum} ${rawUnit}` : formattedNum;

      entries.push({
        period,
        property: propertyName,
        category: combinedCategory,
        value: displayValue,
        numericValue: cleanedNum,
        unit: rawUnit || undefined,
        scope,
        rawDetails: {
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

function parseFlatRows(parsed: ParsedSpreadsheet): NormalizedImportRow[] {
  return parsed.rows.map((row) => {
    const lowerMap = new Map<string, string>();
    parsed.headers.forEach((h) => lowerMap.set(h.toLowerCase(), row[h] || ''));

    const findVal = (keys: string[]): string => {
      for (const [k, v] of lowerMap.entries()) {
        if (keys.some((needle) => k.includes(needle)) && v) return v;
      }
      return '';
    };

    const category =
      findVal(['category', 'utility', 'source', 'type', 'activity', 'item']) ||
      'TTVC Resource Entry';
    const period =
      findVal(['month', 'period', 'date', 'year']) || new Date().toISOString().slice(0, 7);
    const property = findVal(['property', 'hotel', 'site']) || undefined;
    const unit = findVal(['unit', 'uom']) || '';
    const qtyRaw = findVal([
      'quantity', 'qty', 'usage', 'consumption', 'kwh', 'm3', 'kg', 'liters', 'litres', 'amount', 'value',
    ]);

    const parsedNum = parseFloat(qtyRaw.replace(/,/g, ''));
    const numericValue = Number.isFinite(parsedNum) ? parsedNum : undefined;
    const value =
      numericValue !== undefined
        ? `${numericValue.toLocaleString()}${unit ? ` ${unit}` : ''}`
        : qtyRaw || '—';

    return {
      period,
      property,
      category,
      value,
      numericValue,
      unit: unit || undefined,
      scope: inferScope(category, unit),
      rawDetails: row,
    };
  });
}

export const ExcelImport: React.FC<ExcelImportProps> = ({ isOnline, onImported }) => {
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
      const result = await parseSpreadsheetFile(file);
      const matrixResult = tryParseTtvcMatrix(result.matrix);

      if (matrixResult.isMatrix) {
        if (matrixResult.entries.length === 0) {
          throw new Error(
            'Found TTVC table headers, but no non-empty monthly values were detected.',
          );
        }
        setIsMatrixFormat(true);
        setPropertyName(matrixResult.propertyName);
        setNormalizedRows(matrixResult.entries);
      } else {
        setIsMatrixFormat(false);
        setPropertyName(undefined);
        setNormalizedRows(parseFlatRows(result));
      }

      setSelectedFile(file);
      setSheetName(result.sheetName);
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

      const entries: LedgerEntry[] = normalizedRows.map((row, idx) => ({
        id: `excel-${fileHash.slice(0, 8)}-${idx}-${Date.now()}`,
        source: 'excel_import',
        category: row.category,
        scope: row.scope,
        summaryValue: row.value,
        numericValue: row.numericValue,
        unit: row.unit,
        periodOrDate: row.period,
        accountOrRef: row.property ? `${row.property} • ${selectedFile.name}` : selectedFile.name,
        submittedBy: submittedBy.trim(),
        timestamp,
        evidenceHash: fileHash,
        syncStatus: isOnline ? 'synced' : 'queued_offline',
        details: row.rawDetails,
      }));

      addLedgerEntries(entries);
      setImportedCount(entries.length);
      onImported?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to import rows into ledger.');
    } finally {
      setImporting(false);
    }
  };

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
            Upload TTVC Resource Efficiency workbooks (.xlsx or .csv) to preview monthly entries and import them into the ledger.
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

      {/* Upload Dropzone */}
      {normalizedRows.length === 0 && (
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
            Automatically detects multi-month TTVC Resource Efficiency matrices as well as standard CSV spreadsheets.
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

      {error && (
        <div className="p-3 rounded-xl bg-brand-copper-warm/15 border border-brand-copper-warm/40 text-brand-gold-sunset text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Preview Table */}
      {normalizedRows.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-brand-forest-shadow/70 border border-brand-teal-mountain/40 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 text-brand-white font-medium">
              <FileSpreadsheet className="w-4 h-4 text-brand-emerald-electric" />
              <span>{selectedFile?.name}</span>
              <span className="text-brand-seaglass/60">• Sheet: {sheetName}</span>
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
            <span className="px-2.5 py-1 rounded-full bg-brand-emerald-electric/15 text-brand-emerald-mint font-semibold">
              {normalizedRows.length} monthly entries ready
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-brand-teal-mountain/50 bg-brand-midnight/80 max-h-80">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-brand-forest-shadow text-brand-seaglass border-b border-brand-teal-mountain/50">
                <tr>
                  <th className="py-2.5 px-3 font-semibold text-[11px] text-brand-seaglass/60">#</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Period</th>
                  {propertyName && (
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Property</th>
                  )}
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Category</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Value</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-teal-mountain/25">
                {normalizedRows.slice(0, 60).map((row, idx) => (
                  <tr key={idx} className="hover:bg-brand-forest-shadow/40 transition-colors">
                    <td className="py-2 px-3 text-brand-seaglass/50 font-mono">{idx + 1}</td>
                    <td className="py-2 px-3 text-brand-emerald-mint font-mono whitespace-nowrap">
                      {row.period}
                    </td>
                    {propertyName && (
                      <td className="py-2 px-3 text-brand-seaglass whitespace-nowrap">
                        {row.property || propertyName}
                      </td>
                    )}
                    <td className="py-2 px-3 text-brand-white font-medium whitespace-nowrap">
                      {row.category}
                    </td>
                    <td className="py-2 px-3 text-brand-emerald-electric font-semibold whitespace-nowrap">
                      {row.value}
                    </td>
                    <td className="py-2 px-3 text-brand-seaglass/80 whitespace-nowrap">
                      {row.scope}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {normalizedRows.length > 60 && (
            <p className="text-[11px] text-brand-seaglass/60">
              Showing first 60 entries of {normalizedRows.length}. All {normalizedRows.length} entries will be imported.
            </p>
          )}

          {importedCount !== null && (
            <div className="p-3.5 rounded-xl bg-brand-emerald-fresh/10 border border-brand-emerald-fresh/40 text-brand-emerald-mint text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-brand-emerald-electric flex-shrink-0" />
              <span>
                Successfully imported {importedCount} entries into Confirmed Ledger History.
              </span>
            </div>
          )}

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
              disabled={importing || importedCount !== null}
              className="flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-brand-emerald-electric text-brand-midnight text-xs font-bold tracking-wide hover:bg-brand-emerald-fresh transition-all shadow-glow-emerald disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Importing Entries...</span>
                </>
              ) : importedCount !== null ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Imported to Ledger</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirm & Import {normalizedRows.length} Entries</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
