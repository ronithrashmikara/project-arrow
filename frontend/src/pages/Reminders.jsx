import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DataTable, PageHeader, Panel, Status } from '../components/AdminUi'
import { useResource } from '../lib/useResource'

const columns = [
  { key: 'hotel_name', label: 'Hotel' },
  { key: 'message', label: 'Reminder' },
  { key: 'due_date', label: 'Due date' },
  { key: 'days_remaining', label: 'Days remaining', render: (row) => row.days_remaining == null ? '—' : row.days_remaining < 0 ? `${-row.days_remaining} days overdue` : row.days_remaining === 0 ? 'Due today' : `${row.days_remaining} days` },
  { key: 'severity', label: 'Status', render: (row) => <Status warning={row.severity !== 'UPCOMING'}>{row.severity}</Status> },
  { key: 'actions', label: 'Action', render: (row) => (
    <Link className="reminder-link" to={`/hotels?hotelId=${row.hotel_id}`}>View hotel</Link>
  ) },
]

export default function Reminders() {
  const [windowDays, setWindowDays] = useState('30')
  const [severity, setSeverity] = useState('')
  const [search, setSearch] = useState('')
  const reminders = useResource('/admin/reminders?window_days=' + windowDays)
  const records = reminders.data ?? []
  const rows = records.filter((row) => (!severity || row.severity === severity) &&
    row.hotel_name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <>
      <PageHeader title="Reminders" description="Registration checks and expiring registrations."
      >
        <button onClick={reminders.reload}>Refresh reminders</button>
      </PageHeader>
      <Panel title="Action required">
        <div className="filters">
          <label>Expiry window<select value={windowDays} onChange={(event) => setWindowDays(event.target.value)}>
            {[7, 30, 60, 90].map((days) => <option key={days} value={days}>{days} days</option>)}
          </select></label>
          <label>Reminder status<select value={severity} onChange={(event) => setSeverity(event.target.value)}>
            <option value="">All statuses</option>
            {['OVERDUE', 'ACTION', 'UPCOMING'].map((item) => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <label>Search hotels<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        </div>
        {!reminders.loading && !reminders.error && <p>{['OVERDUE', 'ACTION', 'UPCOMING'].map((item) =>
          `${item}: ${records.filter((row) => row.severity === item).length}`).join(' · ')}</p>}
        <DataTable resource={{ ...reminders, data: rows }} columns={columns} empty="No registration reminders match the filters." />
      </Panel>
    </>
  )
}
