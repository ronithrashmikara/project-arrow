import type { LedgerEntry, LedgerSource } from '../services/ledgerStore';

export type LedgerSourceFilter = 'all' | LedgerSource;

/** Filter confirmed ledger entries by source tab and free-text query. */
export function filterLedgerEntries(
  entries: LedgerEntry[],
  sourceFilter: LedgerSourceFilter,
  search: string,
): LedgerEntry[] {
  const query = search.trim().toLowerCase();
  return entries.filter((entry) => {
    if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
    if (!query) return true;
    return (
      entry.category.toLowerCase().includes(query) ||
      entry.summaryValue.toLowerCase().includes(query) ||
      (entry.accountOrRef || '').toLowerCase().includes(query) ||
      entry.periodOrDate.toLowerCase().includes(query) ||
      entry.submittedBy.toLowerCase().includes(query) ||
      entry.evidenceHash.toLowerCase().includes(query)
    );
  });
}
