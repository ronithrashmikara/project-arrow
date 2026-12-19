import type { ParsedSpreadsheet } from './spreadsheetParser';
import type { LedgerEntry } from '../services/ledgerStore';

export interface NormalizedImportRow {
  period: string;
  property?: string;
  category: string;
  value: string;
  numericValue?: number;
  unit?: string;
  scope: 'Scope 1' | 'Scope 2' | 'Scope 3';
  rawDetails: Record<string, string>;
}

export interface NormalizedImportResult {
  isMatrixFormat: boolean;
  propertyName?: string;
  entries: NormalizedImportRow[];
}

/**
 * Strategy interface for spreadsheet normalization (OCP + LSP).
 * Every strategy takes a ParsedSpreadsheet and returns a consistent NormalizedImportResult
 * without mutating the input or throwing undocumented errors.
 */
export interface SpreadsheetImportStrategy {
  readonly id: string;
  supports(parsed: ParsedSpreadsheet): boolean;
  normalize(parsed: ParsedSpreadsheet): NormalizedImportResult;
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function inferScope(category: string, unit: string): 'Scope 1' | 'Scope 2' | 'Scope 3' {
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

export function parseMonthHeader(header: string): number | null {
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

interface TtvcHeaderLocation {
  headerIdx: number;
  catCol: number;
  itemCol: number;
  unitCol: number;
  monthCols: { colIdx: number; monthNum: number; label: string }[];
}

function locateTtvcHeader(matrix: string[][]): TtvcHeaderLocation | null {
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
      return {
        headerIdx: r,
        catCol: foundCat,
        itemCol: foundItem,
        unitCol: foundUnit,
        monthCols: foundMonths,
      };
    }
  }
  return null;
}

export function extractMetadataFromTopRows(topRows: string[][]): {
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

export const ttvcMatrixStrategy: SpreadsheetImportStrategy = {
  id: 'ttvc-matrix',

  supports(parsed: ParsedSpreadsheet): boolean {
    return locateTtvcHeader(parsed.matrix) !== null;
  },

  normalize(parsed: ParsedSpreadsheet): NormalizedImportResult {
    const header = locateTtvcHeader(parsed.matrix);
    if (!header) {
      return { isMatrixFormat: false, entries: [] };
    }

    const { headerIdx, catCol, itemCol, unitCol, monthCols } = header;
    const { propertyName, startYear, endYear } = extractMetadataFromTopRows(
      parsed.matrix.slice(0, headerIdx),
    );

    const entries: NormalizedImportRow[] = [];
    let lastCategory = '';

    for (let r = headerIdx + 1; r < parsed.matrix.length; r++) {
      const row = parsed.matrix[r];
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

      const hasMonthValues = monthCols.some(({ colIdx }) => {
        const val = (row[colIdx] || '').trim();
        if (!val || val === '-' || /^n\/?a$/i.test(val) || val.startsWith('#')) return false;
        return Number.isFinite(parseFloat(val.replace(/,/g, '')));
      });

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

    return { isMatrixFormat: true, propertyName, entries };
  },
};

export const flatTableStrategy: SpreadsheetImportStrategy = {
  id: 'flat-table',

  supports(): boolean {
    return true;
  },

  normalize(parsed: ParsedSpreadsheet): NormalizedImportResult {
    const entries = parsed.rows.map((row) => {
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

    return { isMatrixFormat: false, propertyName: undefined, entries };
  },
};

const DEFAULT_STRATEGIES: readonly SpreadsheetImportStrategy[] = [
  ttvcMatrixStrategy,
  flatTableStrategy,
];

/** Select the first matching strategy and normalize the spreadsheet rows. */
export function normalizeSpreadsheet(
  parsed: ParsedSpreadsheet,
  strategies: readonly SpreadsheetImportStrategy[] = DEFAULT_STRATEGIES,
): NormalizedImportResult {
  const strategy = strategies.find((s) => s.supports(parsed)) || flatTableStrategy;
  const result = strategy.normalize(parsed);
  if (result.isMatrixFormat && result.entries.length === 0) {
    throw new Error(
      'Found TTVC table headers, but no non-empty monthly values were detected.',
    );
  }
  return result;
}

/** Convert normalized import rows into LedgerEntry records ready for persistence. */
export function buildExcelLedgerEntries(params: {
  rows: NormalizedImportRow[];
  fileName: string;
  fileHash: string;
  submittedBy: string;
  timestamp: string;
  isOnline: boolean;
}): LedgerEntry[] {
  const { rows, fileName, fileHash, submittedBy, timestamp, isOnline } = params;
  return rows.map((row, idx) => ({
    id: `excel-${fileHash.slice(0, 8)}-${idx}-${Date.now()}`,
    source: 'excel_import',
    category: row.category,
    scope: row.scope,
    summaryValue: row.value,
    numericValue: row.numericValue,
    unit: row.unit,
    periodOrDate: row.period,
    accountOrRef: row.property ? `${row.property} • ${fileName}` : fileName,
    submittedBy: submittedBy.trim(),
    timestamp,
    evidenceHash: fileHash,
    syncStatus: isOnline ? 'synced' : 'queued_offline',
    details: row.rawDetails,
  }));
}
