import { useState } from 'react'
import { DataTable, PageHeader, Panel, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const path = '/admin/hotels'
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
          {['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'].map((item) => <option key={item}>{item}</option>)}
        </select>
      ),
    },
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
        {message && <p className="error" role="alert">{message}</p>}
        <DataTable resource={hotels} columns={columns} empty="No hotels have been registered." />
      </Panel>
      <Panel title="Register a hotel">
        <CreateForm fields={fields} path={path} prefix="hotel" label="Register hotel" transform={hotelPayload} onCreated={hotels.reload} />
      </Panel>
    </>
  )
}
