import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionLink, DataTable, PageActions, PageHeader, Panel, ResourceNotice, Status } from '../components/AdminUi'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const roleNames = ['ADMIN', 'OWNER', 'REPRESENTATIVE', 'VERIFIER', 'POLICY_ANALYST', 'RESEARCHER']
const empty = { user_id: '', role: 'OWNER', hotel_id: '' }

function needsHotel(role) {
  return role === 'OWNER' || role === 'REPRESENTATIVE'
}

function RoleAssignmentForm({ initial, onSaved }) {
  const hotels = useResource('/admin/hotels')
  const [form, setForm] = useState(initial)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  function change(event) {
    const { name, value } = event.target
    setForm((previous) => ({ ...previous, [name]: value, ...(name === 'role' ? { hotel_id: '' } : {}) }))
  }

  async function save(event) {
    event.preventDefault()
    setPending(true); setError('')
    try {
      await request('/admin/users', { method: 'POST', body: {
        user_id: form.user_id.trim(), role: form.role, hotel_id: needsHotel(form.role) ? Number(form.hotel_id) : null,
      } })
      setForm(empty)
      onSaved()
    } catch (failure) { setError(failure.message) } finally { setPending(false) }
  }

  return (
      <Panel title="Assign or update a role">
        <form onSubmit={save}>
          <div className="form-grid">
            <label>Existing Supabase user ID<input name="user_id" value={form.user_id} onChange={change} required /></label>
            <label>Role<select name="role" aria-label="Role" value={form.role} onChange={change}>
              {roleNames.map((role) => <option key={role}>{role}</option>)}
            </select></label>
            {needsHotel(form.role) && <label>Hotel tenant<select name="hotel_id" aria-label="Hotel tenant" value={form.hotel_id} onChange={change} required>
              <option value="">Select hotel</option>
              {(hotels.data ?? []).map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.hotel_name} (#{hotel.id})</option>)}
            </select></label>}
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          {hotels.error && needsHotel(form.role) && <p role="alert" className="error">{hotels.error}</p>}
          <button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Save role assignment'}</button>
        </form>
      </Panel>
  )
}

function UserManagement() {
  const users = useResource('/admin/users')
  const session = useResource('/auth/session')
  const [params, setParams] = useSearchParams()
  const view = params.get('view') || 'list'
  const editingId = params.get('userId')
  const edited = (users.data ?? []).find((row) => row.user_id === editingId)
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function status(row) {
    setPending(true); setError(''); setMessage('')
    try {
      await request(`/admin/users/${row.id}/status`, { method: 'PATCH', body: { is_active: !row.is_active } })
      setMessage('User access updated.')
      users.reload()
    } catch (failure) { setError(failure.message) } finally { setPending(false) }
  }

  const rows = (users.data ?? []).filter((row) =>
    [row.user_id, row.role, row.hotel_name].some((value) => String(value ?? '').toLowerCase().includes(search.trim().toLowerCase())))
  const columns = [
    { key: 'user_id', label: 'Auth user ID' },
    { key: 'role', label: 'Role' },
    { key: 'hotel_name', label: 'Hotel tenant' },
    { key: 'active', label: 'Status', render: (row) => <Status warning={!row.is_active}>{row.is_active ? 'ACTIVE' : 'DISABLED'}</Status> },
    { key: 'actions', label: 'Actions', render: (row) =>
      row.user_id === session.data?.user_id ? 'Current administrator' : (
        <div className="row-actions">
          <ActionLink to={`/users?view=assign&userId=${encodeURIComponent(row.user_id)}`}>Edit role</ActionLink>
          <button disabled={pending} onClick={() => status(row)}>{row.is_active ? 'Disable access' : 'Enable access'}</button>
        </div>
      ),
    },
  ]

  if (view === 'assign') return <>
    <PageHeader title={editingId ? 'Edit user role' : 'Assign a user role'} description="Use an existing Supabase Auth account.">
      <PageActions><ActionLink to="/users">Back to users</ActionLink></PageActions>
    </PageHeader>
    {editingId && !edited ? <Panel title="User assignment"><ResourceNotice resource={users} /></Panel>
      : edited?.user_id && edited.user_id === session.data?.user_id ? <Panel title="User assignment"><p>You cannot change your own role.</p></Panel>
      : <RoleAssignmentForm key={editingId || 'new'} initial={edited ? { user_id: edited.user_id, role: edited.role, hotel_id: edited.hotel_id ? String(edited.hotel_id) : '' } : empty}
        onSaved={() => { setMessage('Role assignment saved.'); setError(''); users.reload(); setParams({}, { replace: true }) }} />}
  </>
  return (
    <>
      <PageHeader title="Users & roles" description="Assign existing Auth accounts to Project Arrow roles and hotel tenants.">
        <PageActions><ActionLink primary to="/users?view=assign">+ Assign role</ActionLink></PageActions>
      </PageHeader>
      <Panel title="Role assignments">
        <div className="filters"><label>Search users<input value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <DataTable resource={{ ...users, data: rows }} columns={columns} empty="No matching role assignments." />
      </Panel>

    </>
  )
}

export default function Users() {
  const config = useResource('/auth/config')
  if (config.loading) return <p role="status">Checking access configuration…</p>
  if (config.error) return <p className="error" role="alert">{config.error}</p>
  if (config.data?.mode !== 'supabase') {
    return (
      <>
        <PageHeader title="Users & roles" description="Manage hotel tenant access." />
        <Panel title="Shared authentication required">
          <p>Configure Project Arrow's shared Supabase project to enable administrator sign-in, MFA and role assignments.</p>
        </Panel>
      </>
    )
  }
  return <UserManagement />
}
