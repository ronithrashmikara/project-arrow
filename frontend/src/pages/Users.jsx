import { useState } from 'react'
import { DataTable, PageHeader, Panel, Status } from '../components/AdminUi'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const roleNames = ['ADMIN', 'OWNER', 'REPRESENTATIVE', 'VERIFIER', 'POLICY_ANALYST', 'RESEARCHER']
const empty = { user_id: '', role: 'OWNER', hotel_id: '' }

function needsHotel(role) {
  return role === 'OWNER' || role === 'REPRESENTATIVE'
}

function UserManagement() {
  const users = useResource('/admin/users')
  const hotels = useResource('/admin/hotels')
  const session = useResource('/auth/session')
  const [form, setForm] = useState(empty)
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function change(event) {
    const { name, value } = event.target
    setForm((previous) => ({ ...previous, [name]: value, ...(name === 'role' ? { hotel_id: '' } : {}) }))
  }

  async function save(event) {
    event.preventDefault()
    setPending(true); setError(''); setMessage('')
    try {
      await request('/admin/users', { method: 'POST', body: {
        user_id: form.user_id.trim(), role: form.role, hotel_id: needsHotel(form.role) ? Number(form.hotel_id) : null,
      } })
      setForm(empty)
      setMessage('Role assignment saved.')
      users.reload()
    } catch (failure) { setError(failure.message) } finally { setPending(false) }
  }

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
          <button disabled={pending} onClick={() => setForm({ user_id: row.user_id, role: row.role, hotel_id: row.hotel_id ? String(row.hotel_id) : '' })}>Edit role</button>
          <button disabled={pending} onClick={() => status(row)}>{row.is_active ? 'Disable access' : 'Enable access'}</button>
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Users & roles" description="Assign existing Auth accounts to Project Arrow roles and hotel tenants." />
      <Panel title="Role assignments">
        <div className="filters"><label>Search users<input value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <DataTable resource={{ ...users, data: rows }} columns={columns} empty="No matching role assignments." />
      </Panel>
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
          {hotels.error && needsHotel(form.role) && <p role="alert" className="error">{hotels.error}</p>}
          <button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Save role assignment'}</button>
        </form>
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
