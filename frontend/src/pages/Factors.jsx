import { useState } from 'react'
import { DataTable, PageHeader, Panel, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const path = '/factors'
const fields = [
  { name: 'factor_code', label: 'Factor code' },
  { name: 'factor_name', label: 'Factor name' },
  { name: 'scope', label: 'Scope', defaultValue: '2', choices: [['1', '1 · Direct'], ['2', '2 · Purchased energy'], ['3', '3 · Indirect']] },
  { name: 'category', label: 'Category' },
  { name: 'activity_unit', label: 'Activity unit' },
  { name: 'factor_unit', label: 'Factor unit' },
  { name: 'factor_value', label: 'Factor value', inputMode: 'decimal' },
  { name: 'source_name', label: 'Source name' },
  { name: 'version', label: 'Version', type: 'number', min: 1, optional: true },
]

function factorPayload(data) {
  return { ...data, scope: Number(data.scope), version: Number(data.version || 1) }
}

function displayDecimal(value) {
  const text = String(value)
  return text.includes('.') && !/[eE]/.test(text) ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

function Calculation({ factors }) {
  const approved = factors.filter((factor) => factor.status === 'APPROVED')
  const codes = [...new Set(approved.map((factor) => factor.factor_code))]
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function calculate(event) {
    event.preventDefault()
    setResult(null)
    setError('')
    setPending(true)
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget))
      setResult(await request('/ghg/calculate', { method: 'POST', body }))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Panel title="Test a calculation">
      {codes.length ? (
        <form onSubmit={calculate}>
          <div className="form-grid">
            <label>Activity value<input name="activity_value" inputMode="decimal" required /></label>
            <label>Activity unit<input name="activity_unit" placeholder="kWh" required /></label>
            <label>Approved factor
              <select name="factor_code">{codes.map((code) => <option key={code}>{code}</option>)}</select>
            </label>
          </div>
          <button className="primary" disabled={pending}>{pending ? 'Calculating…' : 'Calculate emissions'}</button>
          {error && <p className="error" role="alert">{error}</p>}
          {result && (
            <p className="result" role="status">
              <strong>{displayDecimal(result.emissions_kg_co2e)} kg CO₂e</strong> · {result.factor_code} v{result.factor_version}
            </p>
          )}
        </form>
      ) : <p className="empty">Approve a factor to test a calculation.</p>}
    </Panel>
  )
}

export default function Factors() {
  const factors = useResource(path)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function changeStatus(id, action) {
    setPending(true)
    setMessage('')
    try {
      await request(`${path}/${id}/${action}`, { method: 'PATCH' })
      factors.reload()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setPending(false)
    }
  }

  const columns = [
    { key: 'factor_code', label: 'Code' },
    { key: 'factor_name', label: 'Name' },
    { key: 'factor_value', label: 'Factor', render: (row) => `${row.factor_value} ${row.factor_unit}` },
    { key: 'version', label: 'Version' },
    { key: 'status', label: 'Status', render: (row) => <Status warning={row.status !== 'APPROVED'}>{row.status}</Status> },
    {
      key: 'actions',
      label: 'Action',
      render: (row) => {
        if (row.status === 'INACTIVE') return '—'
        const approved = row.status === 'APPROVED'
        const action = approved ? 'Deactivate' : 'Approve'
        return (
          <button disabled={pending} aria-label={`${action} ${row.factor_code} version ${row.version}`}
            onClick={() => changeStatus(row.id, action.toLowerCase())}>
            {action}
          </button>
        )
      },
    },
  ]

  return (
    <>
      <PageHeader title="Emission factors" description="Manage the approved factors used by the GHG engine." />
      <Panel title="Factor library">
        {message && <p className="error" role="alert">{message}</p>}
        <DataTable resource={factors} columns={columns} empty="No emission factors have been added." />
      </Panel>
      <Panel title="Add a draft factor">
        <CreateForm fields={fields} path={path} prefix="factor" label="Save draft" transform={factorPayload} onCreated={factors.reload} />
      </Panel>
      <Calculation factors={factors.data ?? []} />
    </>
  )
}
