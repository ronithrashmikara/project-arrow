import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionLink, DataTable, PageActions, PageHeader, Panel, RecordDetails, ResourceNotice, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const path = '/admin/hotels'
const statuses = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED']
const verificationFields = [
  { name: 'registration_number', label: 'SLTDA registration number', optional: true },
  { name: 'status', label: 'Verification result', choices: [['VERIFIED', 'Verified'], ['FAILED', 'Failed']] },
  { name: 'reference', label: 'Document or register reference' },
  { name: 'valid_to', label: 'Registration expiry date', type: 'date', optional: true },
]

function verificationPayload(data) {
  return {
    registration_number: data.registration_number.trim() || null,
    status: data.status,
    reference: data.reference.trim(),
    valid_to: data.status === 'VERIFIED' ? data.valid_to || null : null,
  }
}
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
  const [params, setParams] = useSearchParams()
  const selectedId = Number(params.get("hotelId")) || null
  const view = params.get("view") || (selectedId ? "details" : "list")
  const records = hotels.data ?? []
  const rows = records.filter((hotel) => (!statusFilter || hotel.status === statusFilter)
    && [hotel.hotel_name, hotel.registration_number, hotel.district]
      .some((value) => (value ?? '').toLowerCase().includes(query.trim().toLowerCase())))
  const selected = records.find((hotel) => hotel.id === selectedId)
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const columns = [
    { key: 'hotel_name', label: 'Hotel' },
    { key: 'registration_number', label: 'Registration' },
    { key: 'district', label: 'District' },
    { key: 'verification', label: 'SLTDA check', render: (hotel) => (
      <Status warning={hotel.registration_verification_status !== 'VERIFIED'}>{hotel.registration_verification_status}</Status>
    ) },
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
    { key: 'details', label: 'Details', render: (hotel) => <ActionLink to={`/hotels?hotelId=${hotel.id}`}>View hotel</ActionLink> },
  ]

  async function updateStatus(id, status) {
    setPending(true)
    setNotice('')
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

  function saved(text) {
    setNotice(text)
    hotels.reload()
    setParams({}, { replace: true })
  }

  if (view === 'new') return <>
    <PageHeader title="Register a hotel" description="Create a new hotel record.">
      <PageActions><ActionLink to="/hotels">Back to hotels</ActionLink></PageActions>
    </PageHeader>
    <Panel title="Hotel registration">
      <CreateForm fields={fields} path={path} prefix="hotel" label="Register hotel" transform={hotelPayload} onCreated={() => saved('Hotel registered successfully.')} />
    </Panel>
  </>

  if (view === 'verify' || view === 'details') return <>
    <PageHeader title={view === 'verify' ? 'SLTDA registration verification' : 'Hotel details'} description={selected?.hotel_name || 'Review hotel registration information.'}>
      <PageActions>
        <ActionLink to="/hotels">Back to hotels</ActionLink>
        {selected && view === 'details' && <ActionLink primary to={`/hotels?view=verify&hotelId=${selected.id}`}>Record SLTDA check</ActionLink>}
        {selected && view === 'verify' && <ActionLink to={`/hotels?hotelId=${selected.id}`}>Hotel details</ActionLink>}
      </PageActions>
    </PageHeader>
    {!selected ? <Panel title="Hotel"><ResourceNotice resource={hotels} /></Panel>
      : view === 'verify' ? <Panel title="Record SLTDA registration check">
          <p className="empty">Compare the hotel's registration with the SLTDA record or certificate, then record the outcome and evidence reference.</p>
          <CreateForm key={selected.id} fields={verificationFields}
            path={`${path}/${selected.id}/registration-verification`} method="PATCH" prefix="hotel-verification"
            label="Save registration check" transform={verificationPayload}
            initialValues={{
              registration_number: selected.registration_number,
              status: selected.registration_verification_status === 'FAILED' ? 'FAILED' : 'VERIFIED',
              reference: selected.registration_verification_reference,
              valid_to: selected.registration_valid_to,
            }}
            resetOnSuccess={false} onCreated={() => saved('Registration check saved.')} />
        </Panel> : <Panel title="Registration details">
          <RecordDetails fields={[['Hotel', selected.hotel_name], ['Status', selected.status],
            ['Registration', selected.registration_number], ['District', selected.district], ['Email', selected.email],
            ['Phone', selected.phone], ['Hotel type', selected.hotel_type], ['Rooms', selected.room_count],
            ['Registration check', selected.registration_verification_status], ['Evidence reference', selected.registration_verification_reference],
            ['Checked at', selected.registration_checked_at ? new Date(selected.registration_checked_at).toLocaleString() : null],
            ['Valid to', selected.registration_valid_to]]} />
        </Panel>}
  </>

  return (
    <>
      <PageHeader title="Hotels" description="Register hotels and manage their approval status.">
        <PageActions><ActionLink primary to="/hotels?view=new">+ Register hotel</ActionLink></PageActions>
      </PageHeader>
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
        {notice && <p role="status">{notice}</p>}
        <DataTable resource={{ ...hotels, data: rows }} columns={columns}
          empty={records.length ? 'No hotels match the filters.' : 'No hotels have been registered.'} />
      </Panel>
    </>
  )
}
