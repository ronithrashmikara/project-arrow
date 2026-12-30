import { parseApprovalCsv, resolveApprovalCsv } from '../lib/csvFactorApproval.mjs'
import { useEffect, useRef, useState } from 'react'
import { Panel, ResourceNotice } from './AdminUi'
import { approveReviewed, fingerprint, reviewSnapshot } from '../lib/bulkFactorApproval.mjs'

const PAGE_SIZE = 50
const display = (value) => value == null || value === '' ? 'Not specified' : String(value)
const checkboxStyle = { width: '1.1rem', minHeight: 0, height: '1.1rem', accentColor: '#21d995' }

export default function BulkFactorApproval({ resource, request }) {
  const [csvKeys, setCsvKeys] = useState(null)
  const [csvName, setCsvName] = useState('')
  const [csvError, setCsvError] = useState('')
  const [csvReading, setCsvReading] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(new Map())
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const mounted = useRef(true)
  const running = useRef(false)
  const stop = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; stop.current = true }
  }, [])

  const rows = Array.isArray(resource.data) ? resource.data : []
  const drafts = rows.filter((row) => row.status === 'DRAFT')
  const csvResult = csvKeys
    ? resolveApprovalCsv(csvKeys, rows)
    : null
  const categories = [...new Set(drafts.map((row) => String(row.category || '').trim()).filter(Boolean))].sort()
  const q = query.trim().toLowerCase()
  const filtered = drafts.filter((row) =>
    (!csvResult ||
      (!csvResult.issues.length &&
       csvResult.ids.has(Number(row.id)))) &&
    (!category || String(row.category || '').trim() === category) &&
    [row.factor_code, row.factor_name, row.category, row.source_name, row.source_reference].some((value) => String(value || '').toLowerCase().includes(q))
  )
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages - 1)
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const matchingIds = new Set(filtered.map((row) => Number(row.id)))
  const active = drafts.filter((row) => selected.get(Number(row.id))?.fingerprint === fingerprint(row))
  const stale = selected.size - active.length
  const hidden = active.filter((row) => !matchingIds.has(Number(row.id))).length
  const expected = `APPROVE ${active.length}`
  const locked = busy || csvReading || resource.loading || !!resource.error

  function changeSelection(next) {
    setSelected(next)
    setConfirmation('')
    setMessage('')
    setFailure('')
  }

  async function uploadApprovalCsv(event) {

    const file=event.target.files?.[0]
    event.target.value=''

    if(!file)return

    changeSelection(new Map())
    setCsvKeys(new Set())
    setCsvName(file.name)
    setCsvError('')
    setQuery('')
    setCategory('')
    setPage(0)
    setCsvReading(true)

    try {

      if(!file.name.toLowerCase().endsWith('.csv'))
        throw Error('Choose a CSV file')

      if(file.size>2097152)
        throw Error('CSV exceeds 2 MB')

      const text=new TextDecoder(
        'utf-8',{fatal:true}
      ).decode(await file.arrayBuffer())

      setCsvKeys(parseApprovalCsv(text))

    }catch(error){

      setCsvError(error.message)

    }finally{

      setCsvReading(false)
    }
  }

  function clearCsv() {
    setCsvKeys(null)
    setCsvName('')
    setCsvError('')
    setPage(0)
    changeSelection(new Map())
  }

  function downloadDraftCsv() {

    if(filtered.length>5000)return

    const lines=['factor_code,version']

    for(const row of filtered) {
      const code=String(row.factor_code)

      if(/^[\s\uFEFF]*[=+\-@]/.test(code)||
         /^[\t\r\n]/.test(code)){
        setCsvError('Unsafe factor code in export')
        return
      }

      lines.push(
        '"'+code.replaceAll('"','""')+'",'+row.version
      )
    }

    const url=URL.createObjectURL(
      new Blob([lines.join('\r\n')+'\r\n'],{
        type:'text/csv;charset=utf-8'
      })
    )

    const link=document.createElement('a')
    link.href=url
    link.download='Draft_Factors_Approval.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()

    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }

  function selectRows(items) {
    const next = new Map(selected)
    for (const row of items) next.set(Number(row.id), reviewSnapshot(row))
    changeSelection(next)
  }

  function toggle(row) {
    const next = new Map(selected)
    const id = Number(row.id)
    if (next.get(id)?.fingerprint === fingerprint(row)) next.delete(id)
    else next.set(id, reviewSnapshot(row))
    changeSelection(next)
  }

  async function approve() {
    if (running.current || locked || !active.length || stale || hidden || confirmation !== expected) return
    running.current = true
    stop.current = false
    setBusy(true)
    setMessage('')
    setFailure('')
    setProgress({ approved: 0, total: active.length })
    try {
      const result = await approveReviewed({
        request,
        selected: active.map(reviewSnapshot),
        shouldStop: () => stop.current || !mounted.current,
        onProgress: (value) => { if (mounted.current) setProgress(value) },
      })
      if (!mounted.current) return
      setProgress(result)
      setMessage(`${result.approved} of ${result.total} approvals returned successfully.${result.stopped ? ' Batch stopped.' : ''} Reloaded records are authoritative.`)
      if (result.error) setFailure(`Stopped at ${result.error}. Check the refreshed status before retrying; earlier successes are not rolled back.`)
    } catch (error) {
      if (mounted.current) setFailure(error.message)
    } finally {
      running.current = false
      if (mounted.current) {
        setSelected(new Map())
        setConfirmation('')
        setBusy(false)
        resource.reload()
      }
    }
  }

  if ((resource.loading || resource.error) && !rows.length) return <Panel title="Bulk approval"><ResourceNotice resource={resource} /></Panel>
  return (
    <Panel title="Review draft factors">
      <p>Approve only source, geography, date, unit, scope and boundary combinations you have reviewed for reporting. Approval makes the factor available to the official engine; foreign or synthetic examples are not automatically suitable.</p>
      {resource.error && <ResourceNotice resource={resource} />}
      <section style={{marginBottom:'20px'}}>

        <h3>CSV factor approval</h3>

        <p>
          Upload existing factor codes and versions.
          Review matches before selecting and approving.
        </p>

        <label>Upload approval CSV
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={locked}
            onChange={uploadApprovalCsv}
          />
        </label>

        <div className="page-actions">

          <button
            type="button"
            disabled={locked || !filtered.length || filtered.length>5000}
            onClick={downloadDraftCsv}>
            Download matching draft CSV
          </button>

          <button
            type="button"
            disabled={locked || !csvKeys}
            onClick={clearCsv}>
            Clear CSV filter
          </button>

        </div>

        {csvReading && <p role="status">Reading CSV...</p>}

        {csvError &&
          <p className="error" role="alert">{csvError}</p>
        }

        {csvResult && <>

          <p>
            {csvName} | {csvKeys.size} requested |
            {' '}{csvResult.ids.size} matching drafts |
            {' '}{csvResult.approved} already approved
          </p>

          {csvResult.issues.length>0 &&

            <div role="alert" className="error">
              <p>
                CSV approval blocked.
                Correct {csvResult.issues.length} unmatched,
                ambiguous or inactive records and upload again.
              </p>

              <ul>
                {csvResult.issues.slice(0,10).map(
                  (issue,i)=><li key={i}>{issue}</li>
                )}
              </ul>
            </div>

          }

        </>}

      </section>

      <div className="filters">
        <label>Search factors<input value={query} disabled={locked} onChange={(event) => { setQuery(event.target.value); setPage(0); setConfirmation('') }} /></label>
        <label>Category<select value={category} disabled={locked} onChange={(event) => { setCategory(event.target.value); setPage(0); setConfirmation('') }}>
          <option value="">All categories</option>
          {categories.map((name) => <option key={name}>{name}</option>)}
        </select></label>
      </div>
      <p role="status">{drafts.length} loaded drafts · {filtered.length} matching · {active.length} selected{stale ? ` · ${stale} changed` : ''}</p>
      <div className="page-actions">
        <button type="button" disabled={locked || !visible.length} onClick={() => selectRows(visible)}>Select this page</button>
        <button type="button" disabled={locked || !filtered.length} onClick={() => selectRows(filtered)}>Select all {filtered.length} matching drafts</button>
        <button type="button" disabled={locked || !selected.size} onClick={() => changeSelection(new Map())}>Clear selection</button>
      </div>
      {(hidden > 0 || stale > 0) && <p role="alert" className="error">Some selections are outside the current filter or have changed. Clear selection and review again, or restore the filter. Approval is blocked until all selected rows are current and visible in the matching set.</p>}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Draft factor review">
        <table>
          <thead><tr><th>Select</th><th>Factor</th><th>Value</th><th>Scope / category</th><th>Source and reference</th><th>Validity</th></tr></thead>
          <tbody>{visible.map((row) => (
            <tr key={row.id}>
              <td><input type="checkbox" style={checkboxStyle} aria-label={`Select ${row.factor_code} version ${row.version}`} checked={selected.get(Number(row.id))?.fingerprint === fingerprint(row)} disabled={locked} onChange={() => toggle(row)} /></td>
              <td><strong>{row.factor_code} v{row.version}</strong><br />{row.factor_name}</td>
              <td>{display(row.factor_value)} {display(row.factor_unit)}</td>
              <td>{display(row.scope)} · {display(row.category)}<br />Activity: {display(row.activity_unit)}</td>
              <td style={{ minWidth: '16rem', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{display(row.source_name)}<br />{display(row.source_reference)}</td>
              <td>{display(row.valid_from)} – {display(row.valid_to)}</td>
            </tr>
          ))}</tbody>
        </table>
        {!visible.length && <p>No matching drafts.</p>}
      </div>
      <div className="page-actions">
        <button type="button" disabled={locked || currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span>Page {currentPage + 1} / {pages}</span>
        <button type="button" disabled={locked || currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</button>
      </div>
      <div style={{ borderTop: '1px solid currentColor', marginTop: '1rem', paddingTop: '1rem' }}>
        <label>Confirm that all selected factors were reviewed. Type {expected} to start:
          <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={locked || !active.length || !!hidden || !!stale} autoComplete="off" />
        </label>
        <div className="page-actions">
          <button type="button" className="action-primary" disabled={locked || !active.length || !!hidden || !!stale || confirmation !== expected} onClick={approve}>Approve {active.length} reviewed factors</button>
          {busy && <button type="button" onClick={() => { stop.current = true; setMessage('Stopping after the current request…') }}>Stop after current request</button>}
        </div>
        {progress && <p role="status">{progress.approved} / {progress.total} successful requests{progress.current ? ` · ${progress.current}` : ''}</p>}
        {message && <p role="status">{message}</p>}
        {failure && <p className="error" role="alert">{failure}</p>}
        {busy && <p>Keep this page open. Requests run sequentially and stop on the first error or session expiry. Previous successful approvals remain committed.</p>}
      </div>
    </Panel>
  )
}
