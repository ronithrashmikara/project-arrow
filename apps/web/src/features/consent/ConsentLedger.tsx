import { EmptyState, ErrorBox, Pill, Spinner } from '../../components/ui';
import {
  consentRepo,
  type ConsentRepository,
} from './consentRepository';
import { ACTION_LABELS, PURPOSE_LABELS } from './consentLabels';
import { useConsentRecords } from './useConsentRecords';

export function ConsentLedger({
  repository = consentRepo,
}: {
  repository?: ConsentRepository;
}) {
  const { records, loading, error } = useConsentRecords(repository);

  if (loading) return <Spinner label="Loading consent ledger" />;
  if (error) return <ErrorBox message={error} />;
  if (records.length === 0) return <EmptyState message="No consent records yet." />;

  return (
    <>
      <p className="mb-3 text-xs text-soft-sea-glass">
        {records.length} records, newest first
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Consent records, newest first</caption>
          <thead>
            <tr className="border-b border-forest-shadow text-[11px] uppercase tracking-wide text-soft-sea-glass">
              <th scope="col" className="px-5 py-3 font-medium">
                Date and time
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Purpose
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Action
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Recorded by
              </th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => {
              const date = new Date(record.recordedAt);
              const shownDate = Number.isNaN(date.getTime())
                ? record.recordedAt
                : date.toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  });
              return (
                <tr
                  key={record.id}
                  className="border-b border-forest-shadow/60 hover:bg-forest-shadow/50"
                >
                  <th scope="row" className="px-5 py-3 font-medium text-paper tabular-nums">
                    <time dateTime={record.recordedAt}>{shownDate}</time>
                  </th>
                  <td className="px-3 py-3 text-soft-sea-glass">
                    {PURPOSE_LABELS[record.purpose]}
                  </td>
                  <td className="px-3 py-3">
                    <Pill tone={record.action === 'granted' ? 'mint' : 'copper'}>
                      {ACTION_LABELS[record.action]}
                    </Pill>
                  </td>
                  <td className="px-5 py-3 text-soft-sea-glass">
                    {record.recordedBy}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
