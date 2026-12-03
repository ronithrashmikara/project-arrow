import { Footnote, Panel } from '../../components/ui';
import { PageHeader } from '../../components/PageHeader';
import { ConsentLedger } from './ConsentLedger';

export function ConsentLedgerPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Consent ledger"
        subtitle="Every grant and withdrawal, newest first"
      />

      <Panel title="Ledger">
        <ConsentLedger />
      </Panel>

      <Panel title="Why records are never edited or deleted">
        <p className="text-sm leading-6 text-soft-sea-glass">
          Each grant or withdrawal is stored as a new record with its own date and time. Earlier
          records are kept exactly as they were, so there is always a complete, trustworthy
          history of who agreed to what and when. A withdrawal does not erase the earlier grant.
          It adds a newer record that takes priority.
        </p>
        <div className="mt-5">
          <Footnote>Consent records are append-only. This screen cannot change them.</Footnote>
        </div>
      </Panel>
    </div>
  );
}
