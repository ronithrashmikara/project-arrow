import React from 'react';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Loader2,
  Building2,
} from 'lucide-react';
import type { LedgerWriter } from '../services/contracts';
import { useExcelImport } from '../hooks/useExcelImport';

interface ExcelImportProps {
  isOnline: boolean;
  onImported?: () => void;
  ledgerWriter?: Pick<LedgerWriter, 'addMany'>;
}

export const ExcelImport: React.FC<ExcelImportProps> = ({
  isOnline,
  onImported,
  ledgerWriter,
}) => {
  const {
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
  } = useExcelImport({ isOnline, onImported, ledgerWriter });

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
            Supports multi-month TTVC Resource Efficiency workbooks as well as standard Excel and CSV spreadsheets.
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
                  Multi-Month Workbook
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
