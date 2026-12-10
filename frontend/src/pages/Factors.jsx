import { useState } from 'react'
import { DataTable, PageHeader, Panel, RecordDetails, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

const path = '/factors'
const metadataFields = [
  { name: 'factor_name', label: 'Factor name' },
  { name: 'category', label: 'Category' },
  { name: 'factor_value', label: 'Factor value', inputMode: 'decimal' },
  { name: 'source_name', label: 'Source name' },
  { name: 'source_reference', label: 'Source reference', optional: true },
  { name: 'valid_from', label: 'Valid from', type: 'date', optional: true },
  { name: 'valid_to', label: 'Valid to', type: 'date', optional: true },
]
const newFields = [
  { name: 'factor_code', label: 'Factor code' },
  { name: 'scope', label: 'Scope', defaultValue: '2', choices: [['1', '1 · Direct'], ['2', '2 · Purchased energy'], ['3', '3 · Indirect']] },
  { name: 'activity_unit', label: 'Activity unit' },
  { name: 'factor_unit', label: 'Factor unit' },
  { name: 'version', label: 'Version', type: 'number', min: 1, optional: true },
  ...metadataFields,
]

function factorPayload(data) {
  const cleaned = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value.trim()]))
  for (const name of ['source_reference', 'valid_from', 'valid_to']) {
    cleaned[name] ||= null
  }
  if (cleaned.valid_from && cleaned.valid_to && cleaned.valid_from > cleaned.valid_to) {
    throw new Error('Valid from must be on or before valid to.')
  }
  return cleaned
}

function newFactorPayload(data) {
  const cleaned = factorPayload(data)
  return { ...cleaned, scope: Number(cleaned.scope), version: Number(cleaned.version || 1) }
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
      const { activity_value, activity_unit, factor_code } = Object.fromEntries(new FormData(event.currentTarget))
      const body = { activity_value: activity_value.trim(), activity_unit: activity_unit.trim(), factor_code }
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
              <select name="factor_code">{codes.map((code) => <option value={code} key={code}>{code}</option>)}</select>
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

function FactorDetails({ factor }) {
  return (
    <RecordDetails fields={[
      ['Factor', `${factor.factor_code} v${factor.version}`],
      ['Source', factor.source_name],
      ['Reference', factor.source_reference],
      ['Scope', factor.scope],
      ['Category', factor.category],
      ['Activity unit', factor.activity_unit],
      ['Valid from', factor.valid_from],
      ['Valid to', factor.valid_to],
    ]} />
  )
}

export default function Factors() {
  const factors = useResource(path)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const rows = factors.data ?? []
  const selection = rows.find((row) => row.id === selectedId)
  const filtered = rows.filter((row) =>
    (!status || row.status === status)
    && [row.factor_code, row.factor_name, row.category].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())),
  )

  async function changeStatus(row, action) {
    setPending(true)
    setMessage('')
    try {
      await request(`${path}/${row.id}/${action}`, { method: 'PATCH' })
      if (editor?.factor.id === row.id) setEditor(null)
      factors.reload()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setPending(false)
    }
  }

  function openEditor(mode, factor) {
    setSelectedId(factor.id)
    setEditor({ mode, factor })
  }

  function saveFactor(factor) {
    setEditor(null)
    setSelectedId(factor.id)
    factors.reload()
  }

  const columns = [
    { key: 'factor_code', label: 'Code' },
    { key: 'factor_name', label: 'Name' },
    { key: 'factor_value', label: 'Factor', render: (row) => `${row.factor_value} ${row.factor_unit}` },
    { key: 'version', label: 'Version' },
    { key: 'status', label: 'Status', render: (row) => <Status warning={row.status !== 'APPROVED'}>{row.status}</Status> },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="row-actions">
          <button onClick={() => { setSelectedId(row.id); setEditor(null) }}>Details</button>
          {row.status === 'DRAFT' && <button onClick={() => openEditor('edit', row)}>Edit draft</button>}
          {row.status === 'DRAFT' && (
            <button disabled={pending} aria-label={`Approve ${row.factor_code} version ${row.version}`}
              onClick={() => changeStatus(row, 'approve')}>Approve</button>
          )}
          {row.status === 'APPROVED' && (
            <button disabled={pending} onClick={() => changeStatus(row, 'deactivate')}>Deactivate</button>
          )}
          {row.status !== 'DRAFT' && <button onClick={() => openEditor('version', row)}>New version</button>}
        </div>
      ),
    },
  ]

  const nextVersion = editor?.mode === 'version' ? Math.max(...rows
    .filter((row) => row.factor_code === editor.factor.factor_code).map((row) => row.version), editor.factor.version) + 1 : null
  const versionFields = newFields.map((field) => field.name === 'factor_code' ? { ...field, readOnly: true } : field)

  return (
    <>
      <PageHeader title="Emission factors" description="Manage the approved factors used by the GHG engine." />
      <Panel title="Factor library">
        <div className="filters">
          <label>Search factors<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>Factor status
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option><option>DRAFT</option><option>APPROVED</option><option>INACTIVE</option>
            </select>
          </label>
        </div>
        {message && <p className="error" role="alert">{message}</p>}
        <DataTable resource={{ ...factors, data: filtered }} columns={columns}
          empty={rows.length ? 'No factors match the filters.' : 'No emission factors have been added.'} />
      </Panel>
      {selection && <Panel title="Factor details"><FactorDetails factor={selection} /></Panel>}
      {editor?.mode === 'edit' && (
        <Panel title="Edit draft factor">
          <CreateForm key={editor.factor.id} fields={metadataFields} path={`${path}/${editor.factor.id}`} method="PATCH"
            prefix="edit-factor" label="Save changes" transform={factorPayload} initialValues={editor.factor} onCreated={saveFactor} />
          <button className="cancel-action" onClick={() => setEditor(null)}>Cancel edit</button>
        </Panel>
      )}
      {editor?.mode === 'version' && (
        <Panel title="Create a new factor version">
          <CreateForm key={editor.factor.id} fields={versionFields} path={path}
            prefix="version-factor" label="Save new version as draft" transform={newFactorPayload}
            initialValues={{ ...editor.factor, factor_code: editor.factor.factor_code.trim(), version: nextVersion }} onCreated={saveFactor} />
          <button className="cancel-action" onClick={() => setEditor(null)}>Cancel new version</button>
        </Panel>
      )}
      <Panel title="Add a draft factor">
        <CreateForm fields={newFields} path={path} prefix="factor" label="Save draft" transform={newFactorPayload} onCreated={saveFactor} />
      </Panel>
      <Calculation factors={rows} />
    </>
  )
}
