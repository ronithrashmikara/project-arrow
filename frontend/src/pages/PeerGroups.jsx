import { DataTable, PageHeader, Panel } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { useResource } from '../lib/useResource'

const path = '/peer-groups'
const fields = [
  { name: 'group_name', label: 'Group name' },
  { name: 'district', label: 'District', optional: true },
  { name: 'hotel_type', label: 'Hotel type', optional: true },
  { name: 'min_rooms', label: 'Minimum rooms', type: 'number', min: 0, optional: true },
  { name: 'max_rooms', label: 'Maximum rooms', type: 'number', min: 0, optional: true },
]
const columns = fields.map(({ name, label }) => ({ key: name, label }))

function groupPayload(data) {
  const min = data.min_rooms === '' ? null : Number(data.min_rooms)
  const max = data.max_rooms === '' ? null : Number(data.max_rooms)
  if (min !== null && max !== null && min > max) throw new Error('Minimum rooms must not exceed maximum rooms.')
  return { ...data, district: data.district.trim() || null, hotel_type: data.hotel_type.trim() || null, min_rooms: min, max_rooms: max }
}

export default function PeerGroups() {
  const groups = useResource(path)
  return (
    <>
      <PageHeader title="Peer groups" description="Set the criteria used to compare similar hotels." />
      <Panel title="Active groups"><DataTable resource={groups} columns={columns} empty="No active peer groups." /></Panel>
      <Panel title="Create a peer group">
        <CreateForm fields={fields} path={path} prefix="group" label="Create group" transform={groupPayload} onCreated={groups.reload} />
      </Panel>
    </>
  )
}
