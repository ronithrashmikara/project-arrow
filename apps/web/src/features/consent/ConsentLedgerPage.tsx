import { Panel } from '../../components/ui';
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
    </div>
  );
}
