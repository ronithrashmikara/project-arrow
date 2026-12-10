import { useState } from 'react'
import { DataTable, PageHeader, Panel, RecordDetails, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const path = '/admin/hotels'
const statuses = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED']
const fields = [
  { name: 'hotel_name', label: 'Hotel name' },
  { name: 'registration_number', label: 'Registration number', optional: true },
  { name: 'district', label: 'District', optional: true },
  { name: 'email', label: 'Email', type: 'email', optional: true },
  { name: 'phone', label: 'Phone', type: 'tel', optional: true },
]

function hotelPayload(data) {
  return {
    hotel_name: data.hotel_name,
    registration_number: data.registration_number.trim() || null,
    district: data.district.trim() || null,
    email: data.email.trim() || null,
    phone: data.phone.trim() || null,
  }
}

export default function Hotels() {
  const hotels = useResource(path)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const records = hotels.data ?? []
  const rows = records.filter((hotel) => (!statusFilter || hotel.status === statusFilter)
    && [hotel.hotel_name, hotel.registration_number, hotel.district]
      .some((value) => (value ?? '').toLowerCase().includes(query.trim().toLowerCase())))
  const selected = records.find((hotel) => hotel.id === selectedId)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const columns = [
    { key: 'hotel_name', label: 'Hotel' },
    { key: 'registration_number', label: 'Registration' },
    { key: 'district', label: 'District' },
    { key: 'status', label: 'Status', render: (hotel) => <Status warning={hotel.status !== 'APPROVED'}>{hotel.status}</Status> },
    {
      key: 'actions',
      label: 'Change status',
      render: (hotel) => (
        <select aria-label={`Status for ${hotel.hotel_name}`} value={hotel.status} disabled={pending}
          onChange={(event) => updateStatus(hotel.id, event.target.value)}>
          {statuses.map((item) => <option key={item}>{item}</option>)}
        </select>
      ),
    },
    { key: 'details', label: 'Details', render: (hotel) => <button onClick={() => setSelectedId(hotel.id)}>View hotel</button> },
  ]

  async function updateStatus(id, status) {
    setPending(true)
    setMessage('')
    try {
      await request(`${path}/${id}/status`, { method: 'PATCH', body: { status } })
      hotels.reload()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <PageHeader title="Hotels" description="Register hotels and manage their approval status." />
      <Panel title="Hotel records">
        <div className="filters">
          <label>Search hotels<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>Hotel status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {statuses.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
        </div>
        {message && <p className="error" role="alert">{message}</p>}
        <DataTable resource={{ ...hotels, data: rows }} columns={columns}
          empty={records.length ? 'No hotels match the filters.' : 'No hotels have been registered.'} />
      </Panel>
      {selected && (
        <Panel title="Hotel details">
          <RecordDetails fields={[['Hotel', selected.hotel_name], ['Status', selected.status],
            ['Registration', selected.registration_number], ['District', selected.district], ['Email', selected.email],
            ['Phone', selected.phone], ['Hotel type', selected.hotel_type], ['Rooms', selected.room_count]]} />
          <button className="cancel-action" onClick={() => setSelectedId(null)}>Close hotel details</button>
        </Panel>
      )}
      <Panel title="Register a hotel">
        <CreateForm fields={fields} path={path} prefix="hotel" label="Register hotel" transform={hotelPayload} onCreated={hotels.reload} />
      </Panel>
    </>
  )
}
