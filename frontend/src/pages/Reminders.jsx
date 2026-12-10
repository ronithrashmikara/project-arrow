import { Link } from 'react-router-dom'
import { DataTable, PageHeader, Panel, Status } from '../components/AdminUi'
import { useResource } from '../lib/useResource'

const columns = [
  { key: 'hotel_name', label: 'Hotel' },
  { key: 'message', label: 'Reminder' },
  { key: 'due_date', label: 'Due date' },
  { key: 'severity', label: 'Status', render: (row) => <Status warning={row.severity !== 'UPCOMING'}>{row.severity}</Status> },
  { key: 'actions', label: 'Action', render: (row) => (
    <Link className="reminder-link" to={`/hotels?hotelId=${row.hotel_id}`}>View hotel</Link>
  ) },
]

export default function Reminders() {
  const reminders = useResource('/admin/reminders')
  return (
    <>
      <PageHeader title="Reminders" description="Registration checks and expiring registrations."
      >
        <button onClick={reminders.reload}>Refresh reminders</button>
      </PageHeader>
      <Panel title="Action required">
        <DataTable resource={reminders} columns={columns} empty="No registration reminders." />
      </Panel>
    </>
  )
}
