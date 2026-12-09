import { DataTable, PageHeader, Panel } from '../components/AdminUi'
import { useResource } from '../lib/useResource'

const columns = [
  { key: 'created_at', label: 'Recorded at', render: (row) => new Date(row.created_at).toLocaleString() },
  { key: 'action', label: 'Action' },
  { key: 'entity_type', label: 'Entity' },
  { key: 'entity_id', label: 'Record ID' },
  { key: 'user_id', label: 'User ID' },
]

export default function AuditLogs() {
  const audit = useResource('/audit')
  return (
    <>
      <PageHeader title="Audit logs" description="Review recorded administration events.">
        <button onClick={audit.reload}>Refresh logs</button>
      </PageHeader>
      <Panel title="Activity history"><DataTable resource={audit} columns={columns} empty="No audit events have been recorded." /></Panel>
    </>
  )
}
