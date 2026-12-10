import { useState } from 'react'
import { DataTable, PageHeader, Panel, RecordDetails } from '../components/AdminUi'
import { useResource } from '../lib/useResource'

const formatDate = (value) => new Date(value).toLocaleString()
const initialFilters = { search: '', action: '', entity_type: '', from_date: '', to_date: '' }
const limit = 25

function downloadPage(data, filters) {
  const file = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), filters, ...data }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = 'arrow-audit-page.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function AuditLogs() {
  const [draft, setDraft] = useState(initialFilters)
  const [filters, setFilters] = useState(initialFilters)
  const [offset, setOffset] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const params = new URLSearchParams({ ...filters, limit: String(limit), offset: String(offset) })
  for (const field of ['from_date', 'to_date']) {
    if (!filters[field]) params.delete(field)
  }
  const audit = useResource('/audit/page?' + params)
  const records = audit.data?.items ?? []
  const total = audit.data?.total ?? 0
  const selected = records.find((row) => row.id === selectedId)
  const columns = [
    { key: 'created_at', label: 'Recorded at', render: (row) => formatDate(row.created_at) },
    { key: 'action', label: 'Action' },
    { key: 'entity_type', label: 'Entity' },
    { key: 'entity_id', label: 'Record ID' },
    { key: 'user_id', label: 'User ID' },
    { key: 'details', label: 'Details', render: (row) => <button onClick={() => setSelectedId(row.id)}>View event</button> },
  ]

  function apply(event) {
    event.preventDefault()
    setOffset(0)
    setSelectedId(null)
    setFilters({ ...draft })
  }

  function clear() {
    setDraft(initialFilters)
    setFilters(initialFilters)
    setSelectedId(null)
    setOffset(0)
  }

  function move(next) {
    setSelectedId(null)
    setOffset(next)
  }

  const dateInvalid = draft.from_date && draft.to_date && draft.from_date > draft.to_date

  return (
    <>
      <PageHeader title="Audit logs" description="Search and inspect append-only administration events.">
        <button onClick={audit.reload}>Refresh logs</button>
      </PageHeader>
      <Panel title="Activity history">
        <form onSubmit={apply}>
          <div className="filters">
            <label>Search audit events<input maxLength={200} value={draft.search} onChange={(event) => setDraft({ ...draft, search: event.target.value })} /></label>
            <label>Event action<input placeholder="e.g. HOTEL_APPROVED" maxLength={100} value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })} /></label>
            <label>Entity type
              <select value={draft.entity_type} onChange={(event) => setDraft({ ...draft, entity_type: event.target.value })}>
                <option value="">All entities</option>
                {['HOTEL', 'EMISSION_FACTOR', 'PEER_GROUP', 'USER_ROLE'].map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>From date (UTC)<input type="date" value={draft.from_date} onChange={(event) => setDraft({ ...draft, from_date: event.target.value })} /></label>
            <label>To date (UTC)<input type="date" value={draft.to_date} onChange={(event) => setDraft({ ...draft, to_date: event.target.value })} /></label>
          </div>
          {dateInvalid && <p className="error" role="alert">From date must be on or before to date.</p>}
          <div className="filters">
            <button type="submit" disabled={Boolean(dateInvalid)}>Apply filters</button>
            <button type="button" onClick={clear}>Clear filters</button>
          </div>
        </form>
        <DataTable resource={{ ...audit, data: records }} columns={columns} empty="No audit events match the filters." />
        {!audit.loading && !audit.error && (
          <>
            <p>{records.length ? offset + 1 : 0}–{offset + records.length} of {total} matching events</p>
            <div className="filters">
              <button disabled={offset === 0} onClick={() => move(Math.max(0, offset - limit))}>Previous page</button>
              <button disabled={offset + limit >= total} onClick={() => move(offset + limit)}>Next page</button>
              <button disabled={!records.length} onClick={() => downloadPage(audit.data, filters)}>Download current page (JSON)</button>
            </div>
          </>
        )}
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
