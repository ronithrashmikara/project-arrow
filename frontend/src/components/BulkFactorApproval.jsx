import { useEffect, useRef, useState } from 'react'
import { Panel, ResourceNotice } from './AdminUi'
import { approveReviewed, fingerprint, reviewSnapshot } from '../lib/bulkFactorApproval.mjs'

const PAGE_SIZE = 50
const display = (value) => value == null || value === '' ? 'Not specified' : String(value)
const checkboxStyle = { width: '1.1rem', minHeight: 0, height: '1.1rem', accentColor: '#21d995' }

export default function BulkFactorApproval({ resource, request }) {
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
  const categories = [...new Set(drafts.map((row) => String(row.category || '').trim()).filter(Boolean))].sort()
  const q = query.trim().toLowerCase()
  const filtered = drafts.filter((row) =>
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
  const locked = busy || resource.loading || !!resource.error

  function changeSelection(next) {
    setSelected(next)
    setConfirmation('')
    setMessage('')
    setFailure('')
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
