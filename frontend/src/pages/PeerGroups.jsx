import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionLink, DataTable, PageActions, PageHeader, Panel, RecordDetails, ResourceNotice, Status } from '../components/AdminUi'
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

function PeerMatchForm() {
  const [match, setMatch] = useState(null)
  return (
    <Panel title="Test a peer-group match">
      <CreateForm fields={matchFields} path={`${path}/match`} prefix="match-group" label="Find matching group"
        transform={(data) => { setMatch(null); return matchPayload(data) }}
        onCreated={setMatch} resetOnSuccess={false} successMessage="" />
      {match && <div role="status" className="match-result">
        <RecordDetails fields={[['Matching group', match.group_name], ['District', match.district],
          ['Hotel type', match.hotel_type], ['Minimum rooms', match.min_rooms], ['Maximum rooms', match.max_rooms]]} />
      </div>}
    </Panel>
  )
}

export default function PeerGroups() {
  const groups = useResource(`${path}?include_inactive=true`)
  const [onlyActive, setOnlyActive] = useState(true)
  const [params, setParams] = useSearchParams()
  const view = params.get("view") || "list"
  const editing = (groups.data ?? []).find((group) => String(group.id) === params.get("groupId"))
  const [notice, setNotice] = useState("")
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  function refreshGroups() {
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
          <ActionLink to={`/peer-groups?view=edit&groupId=${group.id}`}>Edit group</ActionLink>
          <button disabled={pending} onClick={() => changeStatus(group)}>{group.is_active ? 'Archive' : 'Restore'}</button>
        </div>
      ),
    },
  ]
  const rows = (groups.data ?? []).filter((group) => group.is_active || !onlyActive)

  function saved() {
    refreshGroups()
    setNotice('Peer-group rule saved.')
    setParams({}, { replace: true })
  }

  const back = <PageActions><ActionLink to="/peer-groups">Back to peer groups</ActionLink></PageActions>
  if (view === 'new' || view === 'edit') return <>
    <PageHeader title={view === 'new' ? 'New peer group' : 'Edit peer group'} description="Configure criteria for comparing similar hotels.">{back}</PageHeader>
    {view === 'new' ? <Panel title="Create a peer group">
      <CreateForm fields={fields} path={path} prefix="group" label="Create group" transform={groupPayload} onCreated={saved} />
    </Panel> : <Panel title="Edit peer-group rule">
      {editing ? <CreateForm key={editing.id} fields={fields} path={`${path}/${editing.id}`} method="PUT"
        prefix="edit-group" label="Save group changes" transform={groupPayload} initialValues={editing} onCreated={saved} />
        : <ResourceNotice resource={groups} />}
    </Panel>}
  </>
  if (view === 'match') return <>
    <PageHeader title="Peer-group matching" description="Test which active rule matches a hotel.">{back}</PageHeader>
    <PeerMatchForm />
  </>
  return (
    <>
      <PageHeader title="Peer groups" description="Set the criteria used to compare similar hotels.">
        <PageActions><ActionLink primary to="/peer-groups?view=new">+ Create peer group</ActionLink><ActionLink to="/peer-groups?view=match">Test peer-group match</ActionLink></PageActions>
      </PageHeader>
      <Panel title="Peer-group rules">
        <label className="checkbox-filter">
          <input type="checkbox" checked={!onlyActive} onChange={(event) => setOnlyActive(!event.target.checked)} /> Show archived groups
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <DataTable resource={{ ...groups, data: rows }} columns={columns} empty="No peer groups to display." />
      </Panel>
    </>
  )
}
