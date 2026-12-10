import { useState } from 'react'
import { DataTable, PageHeader, Panel, RecordDetails, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const path = '/peer-groups'
const fields = [
  { name: 'group_name', label: 'Group name' },
  { name: 'district', label: 'District', optional: true },
  { name: 'hotel_type', label: 'Hotel type', optional: true },
  { name: 'min_rooms', label: 'Minimum rooms', type: 'number', min: 0, optional: true },
  { name: 'max_rooms', label: 'Maximum rooms', type: 'number', min: 0, optional: true },
]
const matchFields = [
  { name: 'district', label: 'District' },
  { name: 'hotel_type', label: 'Hotel type' },
  { name: 'room_count', label: 'Room count', type: 'number', min: 0 },
]

function groupPayload(data) {
  const min = data.min_rooms === '' ? null : Number(data.min_rooms)
  const max = data.max_rooms === '' ? null : Number(data.max_rooms)
  if (min !== null && max !== null && min > max) throw new Error('Minimum rooms must not exceed maximum rooms.')
  return {
    group_name: data.group_name.trim(), district: data.district.trim() || null,
    hotel_type: data.hotel_type.trim() || null, min_rooms: min, max_rooms: max,
  }
}

function matchPayload(data) {
  return { district: data.district.trim(), hotel_type: data.hotel_type.trim(), room_count: Number(data.room_count) }
}

export default function PeerGroups() {
  const groups = useResource(`${path}?include_inactive=true`)
  const [onlyActive, setOnlyActive] = useState(true)
  const [editing, setEditing] = useState(null)
  const [match, setMatch] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  function refreshGroups() {
    setEditing(null)
    setMatch(null)
    groups.reload()
  }

  async function changeStatus(group) {
    setPending(true)
    setError('')
    try {
      await request(`${path}/${group.id}/status`, { method: 'PATCH', body: { is_active: !group.is_active } })
      refreshGroups()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setPending(false)
    }
  }

  const columns = [
    ...fields.map(({ name, label }) => ({ key: name, label })),
    { key: 'status', label: 'Status', render: (group) => <Status warning={!group.is_active}>{group.is_active ? 'Active' : 'Archived'}</Status> },
    {
      key: 'actions', label: 'Actions', render: (group) => (
        <div className="row-actions">
          <button onClick={() => setEditing(group)}>Edit group</button>
          <button disabled={pending} onClick={() => changeStatus(group)}>{group.is_active ? 'Archive' : 'Restore'}</button>
        </div>
      ),
    },
  ]
  const rows = (groups.data ?? []).filter((group) => group.is_active || !onlyActive)

  return (
    <>
      <PageHeader title="Peer groups" description="Set the criteria used to compare similar hotels." />
      <Panel title="Peer-group rules">
        <label className="checkbox-filter">
          <input type="checkbox" checked={!onlyActive} onChange={(event) => setOnlyActive(!event.target.checked)} /> Show archived groups
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <DataTable resource={{ ...groups, data: rows }} columns={columns} empty="No peer groups to display." />
      </Panel>
      {editing && (
        <Panel title="Edit peer-group rule">
          <CreateForm key={editing.id} fields={fields} path={`${path}/${editing.id}`} method="PUT"
            prefix="edit-group" label="Save group changes" transform={groupPayload} initialValues={editing} onCreated={refreshGroups} />
          <button className="cancel-action" onClick={() => setEditing(null)}>Cancel edit</button>
        </Panel>
      )}
      <Panel title="Create a peer group">
        <CreateForm fields={fields} path={path} prefix="group" label="Create group" transform={groupPayload} onCreated={refreshGroups} />
      </Panel>
      <Panel title="Test a peer-group match">
        <CreateForm fields={matchFields} path={`${path}/match`} prefix="match-group" label="Find matching group"
          transform={(data) => { setMatch(null); return matchPayload(data) }}
          onCreated={setMatch} resetOnSuccess={false} successMessage="" />
        {match && (
          <div role="status" className="match-result">
            <RecordDetails fields={[['Matching group', match.group_name], ['District', match.district],
              ['Hotel type', match.hotel_type], ['Minimum rooms', match.min_rooms], ['Maximum rooms', match.max_rooms]]} />
          </div>
        )}
      </Panel>
    </>
  )
}
