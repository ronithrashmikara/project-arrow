import { useState } from 'react'
import { DataTable, PageHeader, Panel, RecordDetails } from '../components/AdminUi'
import { useResource } from '../lib/useResource'

const formatDate = (value) => new Date(value).toLocaleString()

export default function AuditLogs() {
  const audit = useResource('/audit')
  const [query, setQuery] = useState('')
  const [action, setAction] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const records = audit.data ?? []
  const actions = [...new Set(records.map((row) => row.action))].sort()
  const search = query.trim().toLowerCase()
  const rows = records.filter((row) => (!action || row.action === action)
    && [row.action, row.entity_type, row.entity_id, row.user_id]
      .some((value) => String(value ?? '').toLowerCase().includes(search)))
  const selected = records.find((row) => row.id === selectedId)
  const columns = [
    { key: 'created_at', label: 'Recorded at', render: (row) => formatDate(row.created_at) },
    { key: 'action', label: 'Action' },
    { key: 'entity_type', label: 'Entity' },
    { key: 'entity_id', label: 'Record ID' },
    { key: 'user_id', label: 'User ID' },
    { key: 'details', label: 'Details', render: (row) => <button onClick={() => setSelectedId(row.id)}>View event</button> },
  ]

  return (
    <>
      <PageHeader title="Audit logs" description="Review recorded administration events.">
        <button onClick={audit.reload}>Refresh logs</button>
      </PageHeader>
      <Panel title="Activity history">
        <div className="filters">
          <label>Search audit events<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>Event action
            <select value={action} onChange={(event) => setAction(event.target.value)}>
              <option value="">All actions</option>
              {actions.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
        </div>
        <DataTable resource={{ ...audit, data: rows }} columns={columns}
          empty={records.length ? 'No audit events match the filters.' : 'No audit events have been recorded.'} />
      </Panel>
      {selected && (
        <Panel title="Event details">
          <RecordDetails fields={[['Event ID', selected.id], ['Action', selected.action],
            ['Recorded at', formatDate(selected.created_at)], ['Entity', selected.entity_type], ['Record ID', selected.entity_id],
            ['User ID', selected.user_id ?? 'Unattributed local action']]} />
          {selected.details && <pre className="audit-payload">{JSON.stringify(selected.details, null, 2)}</pre>}
          <button className="cancel-action" onClick={() => setSelectedId(null)}>Close event details</button>
        </Panel>
      )}
    </>
  )
}
