import '../arrow-workbench.css'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionLink, DataTable, PageActions, PageHeader, Panel, RecordDetails, ResourceNotice, Status } from '../components/AdminUi'
import CreateForm from '../components/CreateForm'
import ReferenceFactors from '../components/ReferenceFactors'
import BulkFactorApproval from '../components/BulkFactorApproval'
import FactorPreview, { Biomass } from '../components/FactorPreview'
import CsvEmissionCalculator from '../components/CsvEmissionCalculator'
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

const historyKey = 'arrow-admin-test-calculations-v1'

function readHistory() {
  try {
    const entries = JSON.parse(sessionStorage.getItem(historyKey) || '[]')
    return Array.isArray(entries) ? entries.slice(0, 20) : []
  } catch {
    return []
  }
}

function downloadTrace(result) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `arrow-${result.factor_code.replace(/[^a-z0-9_-]/gi, '_')}-v${result.factor_version}-${result.reporting_date}.json`
  link.click()
  URL.revokeObjectURL(url)
}

function Calculation({ factors }) {
  const approved = factors.filter((factor) => factor.status === 'APPROVED')
  const codes = [...new Set(approved.map((factor) => factor.factor_code))]
  const [inputs, setInputs] = useState({ activity_value: '', activity_unit: '', factor_code: '', reporting_date: '', factor_version: '' })
  const [result, setResult] = useState(null)
  const [history, setHistory] = useState(readHistory)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const factorCode = inputs.factor_code
  const versions = approved.filter((factor) => factor.factor_code === factorCode)
    .sort((left, right) => right.version - left.version)
  const factorVersion = inputs.factor_version
  const codeAvailable = codes.includes(factorCode)
  const versionAvailable = !factorVersion || versions.some((factor) => String(factor.version) === factorVersion)

  function updateInput(event) {
    const { name, value } = event.target
    setInputs((previous) => ({ ...previous, factor_code: factorCode, [name]: value, ...(name === 'factor_code' ? { factor_version: '' } : {}) }))
    setResult(null)
  }

  function updateHistory(entries) {
    setHistory(entries)
    try {
      sessionStorage.setItem(historyKey, JSON.stringify(entries))
    } catch {
      // Keep history in memory when browser storage is unavailable.
    }
  }

  function loadInputs(entry) {
    setInputs({
      activity_value: String(entry.activity_value),
      activity_unit: entry.input_activity_unit,
      factor_code: entry.factor_code,
      reporting_date: entry.reporting_date,
      factor_version: String(entry.factor_version),
    })
    setResult(null)
    setError('')
  }

  async function calculate(event) {
    event.preventDefault()
    setResult(null)
    setError('')
    setPending(true)
    try {
      const body = { activity_value: inputs.activity_value.trim(), activity_unit: inputs.activity_unit.trim(), factor_code: factorCode }
      if (inputs.reporting_date) body.reporting_date = inputs.reporting_date
      if (factorVersion) body.factor_version = Number(factorVersion)
      const calculation = await request('/ghg/calculate', { method: 'POST', body })
      setResult(calculation)
      updateHistory([{ ...calculation, calculated_at: new Date().toISOString() }, ...history].slice(0, 20))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <CsvEmissionCalculator factors={factors} />
      <Panel title="Test a calculation">
        {(codes.length > 0 || factorCode) ? (
          <form onSubmit={calculate}>
            <div className="form-grid">
              <label>Activity value<input name="activity_value" inputMode="decimal" value={inputs.activity_value} onChange={updateInput} disabled={pending} required /></label>
              <label>Activity unit<input name="activity_unit" placeholder="kWh" value={inputs.activity_unit} onChange={updateInput} disabled={pending} required /></label>
              <label>Approved factor
                <select name="factor_code" value={factorCode} onChange={updateInput} disabled={pending}>
                  <option value="">Select an approved factor</option>
                  {factorCode && !codeAvailable && <option value={factorCode}>{factorCode} (unavailable)</option>}
                  {codes.map((code) => <option value={code} key={code}>{code}</option>)}
                </select>
              </label>
              <label>Reporting date (today if blank)
                <input name="reporting_date" type="date" value={inputs.reporting_date} onChange={updateInput} disabled={pending} />
              </label>
              <label>Factor version
                <select name="factor_version" value={factorVersion} onChange={updateInput} disabled={pending}>
                  <option value="">Latest valid version</option>
                  {!versionAvailable && <option value={factorVersion}>v{factorVersion} (unavailable)</option>}
                  {versions.map((factor) => <option key={factor.id} value={factor.version}>v{factor.version}</option>)}
                </select>
              </label>
            </div>
            <button className="primary" disabled={pending || !codeAvailable || !versionAvailable}>{pending ? 'Calculating…' : 'Calculate emissions'}</button>
            {factorCode && (!codeAvailable || !versionAvailable) && <p className="error">The selected factor version is no longer approved. Choose another version or download the earlier result.</p>}
            {error && <p className="error" role="alert">{error}</p>}
          </form>
        ) : <p className="empty">Approve a factor to test a calculation.</p>}
        {result && (
          <div className="calculation-result">
            <p className="result" role="status">
              <strong>{displayDecimal(result.emissions_kg_co2e)} kg CO₂e</strong> · {result.factor_code} v{result.factor_version}
            </p>
            <RecordDetails fields={[
              ['Reporting date', result.reporting_date],
              ['Converted activity', `${displayDecimal(result.converted_activity_value)} ${result.activity_unit}`],
              ['Factor', `${displayDecimal(result.factor_value)} ${result.factor_unit}`],
              ['Source', result.source_name],
              ['Source reference', result.source_reference],
            ]} />
            <button className="cancel-action" onClick={() => downloadTrace(result)}>Download result JSON</button>
          </div>
        )}
      </Panel>
      <Panel title="Calculation history">
        <p className="empty">Last 20 successful test calculations in this browser tab. Download a result to retain its factor details.</p>
        {history.length > 0 && (
          <>
            <DataTable resource={{ data: history.map((entry, index) => ({ ...entry, id: index })) }} empty="No calculations yet." columns={[
              { key: 'reporting_date', label: 'Reporting date' },
              { key: 'input', label: 'Activity', render: (entry) => `${displayDecimal(entry.activity_value)} ${entry.input_activity_unit}` },
              { key: 'factor', label: 'Factor', render: (entry) => `${entry.factor_code} v${entry.factor_version}` },
              { key: 'emissions', label: 'kg CO₂e', render: (entry) => displayDecimal(entry.emissions_kg_co2e) },
              { key: 'actions', label: 'Actions', render: (entry) => (
                <div className="row-actions">
                  <button disabled={pending || !approved.some((factor) => factor.factor_code === entry.factor_code && factor.version === entry.factor_version)}
                    onClick={() => loadInputs(entry)}>Load inputs</button>
                  <button onClick={() => {
                    const exported = { ...entry }
                    delete exported.id
                    downloadTrace(exported)
                  }}>Download JSON</button>
                </div>
              ) },
            ]} />
            <button className="cancel-action" disabled={pending} onClick={() => updateHistory([])}>Clear test history</button>
          </>
        )}
      </Panel>
    </>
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

function FactorsContent() {
  const factors = useResource(path)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [params, setParams] = useSearchParams()
  const view = params.get('view') || 'list'
  const selectedId = Number(params.get('factorId')) || null
  const [notice, setNotice] = useState('')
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
    setNotice('')
    setMessage('')
    try {
      await request(`${path}/${row.id}/${action}`, { method: 'PATCH' })
      factors.reload()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setPending(false)
    }
  }

  function saveFactor() {
    setNotice('Factor saved successfully.')
    factors.reload()
    setParams({}, { replace: true })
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
          <ActionLink to={`/factors?view=details&factorId=${row.id}`}>Details</ActionLink>
          {row.status === 'DRAFT' && <ActionLink to={`/factors?view=edit&factorId=${row.id}`}>Edit draft</ActionLink>}
          {row.status === 'DRAFT' && (
            <button disabled={pending} aria-label={`Approve ${row.factor_code} version ${row.version}`}
              onClick={() => changeStatus(row, 'approve')}>Approve</button>
          )}
          {row.status === 'APPROVED' && (
            <button disabled={pending} onClick={() => changeStatus(row, 'deactivate')}>Deactivate</button>
          )}
          {row.status !== 'DRAFT' && <ActionLink to={`/factors?view=version&factorId=${row.id}`}>New version</ActionLink>}
        </div>
      ),
    },
  ]

  const nextVersion = selection ? Math.max(...rows
    .filter((row) => row.factor_code === selection.factor_code).map((row) => row.version), selection.version) + 1 : null
  const versionFields = newFields.map((field) => field.name === 'factor_code' ? { ...field, readOnly: true } : field)

  const back = <PageActions><ActionLink to="/factors">Back to factor library</ActionLink></PageActions>
  if (view === 'calculate') return <>
    <PageHeader title="Emission calculator" description="Calculate emissions using an approved, date-valid factor."><PageActions><ActionLink primary to="/factors?view=biomass">Biomass calculator (demo)</ActionLink><ActionLink to="/factors">Back to factor library</ActionLink></PageActions></PageHeader>
    {factors.loading || factors.error ? <Panel title="Approved factors"><ResourceNotice resource={factors} /></Panel> : <Calculation factors={rows} />}
  </>
  if (view === 'biomass') return <>
    <PageHeader title="Biomass combustion calculator" description="Development preview only. Separate biogenic CO₂ memo and Scope 1 CH₄/N₂O; no official record is saved.">
      <PageActions>
        <ActionLink primary to="/factors?view=calculate">Emission calculator</ActionLink>
        <ActionLink to="/factors">Back to factor library</ActionLink>
      </PageActions>
    </PageHeader>
    <Biomass />
  </>
  if (view === 'preview') return <>
    <PageHeader title="Factor and biomass preview" description="Development calculations using the accessible factor library. No official records are saved.">{back}</PageHeader>
    {factors.loading || factors.error ? <Panel title="Factor library"><ResourceNotice resource={factors} /></Panel> : <FactorPreview factors={rows} />}
  </>
  if (view === 'bulk-approval') return <>
    <PageHeader title="Bulk approval" description="Review and approve selected draft factors using the existing authorization checks.">{back}</PageHeader>
    <BulkFactorApproval resource={factors} request={request} />
  </>
  if (view === 'catalog') return <>
    <PageHeader title="Reference factor catalog" description="Import source-backed candidates as drafts.">{back}</PageHeader>
    <ReferenceFactors factors={rows} onImported={factors.reload} />
  </>
  if (view === 'new') return <>
    <PageHeader title="New emission factor" description="Create a draft factor for review and approval.">{back}</PageHeader>
    <Panel title="Add a draft factor">
      <CreateForm fields={newFields} path={path} prefix="factor" label="Save draft" transform={newFactorPayload} onCreated={saveFactor} />
    </Panel>
  </>
  if (['edit', 'version', 'details'].includes(view)) return <>
    <PageHeader title={view === 'edit' ? 'Edit emission factor' : view === 'version' ? 'New factor version' : 'Emission factor details'} description={selection?.factor_name || 'Review factor information.'}>{back}</PageHeader>
    {!selection ? <Panel title="Factor"><ResourceNotice resource={factors} /></Panel>
      : view === 'edit' && selection.status === 'DRAFT' ? <Panel title="Edit draft factor">
        <CreateForm key={selection.id} fields={metadataFields} path={`${path}/${selection.id}`} method="PATCH"
          prefix="edit-factor" label="Save changes" transform={factorPayload} initialValues={selection} onCreated={saveFactor} />
      </Panel> : view === 'version' && selection.status !== 'DRAFT' ? <Panel title="Create a new factor version">
        <CreateForm key={selection.id} fields={versionFields} path={path}
          prefix="version-factor" label="Save new version as draft" transform={newFactorPayload}
          initialValues={{ ...selection, factor_code: selection.factor_code.trim(), version: nextVersion }} onCreated={saveFactor} />
      </Panel> : <Panel title="Factor details"><FactorDetails factor={selection} /></Panel>}
  </>

  return (
    <>
      <PageHeader title="Emission factors" description="Manage the approved factors used by the GHG engine.">
        <PageActions>
          <ActionLink primary to="/factors?view=calculate">Calculate emissions</ActionLink>
          <ActionLink to="/factors?view=preview">Factor &amp; biomass preview</ActionLink>
          <ActionLink to="/factors?view=biomass">Biomass calculator (demo)</ActionLink>
          <ActionLink to="/factors?view=new">+ Add factor</ActionLink>
          <ActionLink to="/factors?view=catalog">Reference catalog</ActionLink>
          <ActionLink to="/factors?view=bulk-approval">Bulk Approve</ActionLink>
        </PageActions>
      </PageHeader>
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
        {notice && <p role="status">{notice}</p>}
        <DataTable resource={{ ...factors, data: filtered }} columns={columns}
          empty={rows.length ? 'No factors match the filters.' : 'No emission factors have been added.'} />
      </Panel>
    </>
  )
}


export default function Factors() {
  return (
    <div className="arrow-workbench">
      <FactorsContent />
    </div>
  )
}
