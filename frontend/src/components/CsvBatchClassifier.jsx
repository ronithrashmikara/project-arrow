import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DataTable, Panel } from './AdminUi'
import { request } from '../lib/api'
import { MAX_CSV_BYTES, MAX_CSV_ROWS, CSV_TEMPLATE, prepareCsv, classifyCsvRows, exportResults } from '../lib/csvClassifier.mjs'

function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 500)
}

export default function CsvBatchClassifier() {
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState([])
  const [results, setResults] = useState([])
  const [busy, setBusy] = useState(false)
  const [loadingFile, setLoadingFile] = useState(false)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const pageSize = 25
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize))
  const classified = results.filter(r => r.prediction.category).length

  async function selectFile(event) {
    const file = event.target.files?.[0]
    setRows([]); setResults([]); setPage(0); setError(''); setFileName(file?.name ?? '')
    if (!file) return
    setLoadingFile(true)
    try {
      if (!file.name.toLowerCase().endsWith('.csv')) throw new Error('Choose a .csv file.')
      if (file.size > MAX_CSV_BYTES) throw new Error('CSV exceeds 2 MB.')
      // Read UTF-8 strictly; do not silently replace malformed descriptions.
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      setRows(prepareCsv(text))
    } catch (failure) {
      setError(failure.message || 'Could not read CSV. Save it as UTF-8 and try again.')
    } finally { setLoadingFile(false) }
  }

  async function classify(event) {
    event.preventDefault()
    if (busy || loadingFile || !rows.length) return
    setBusy(true); setError(''); setResults([]); setPage(0)
    try {
      await classifyCsvRows(rows, request, chunk => setResults(old => [...old, ...chunk]))
    } catch (failure) {
      setError('Batch stopped: ' + failure.message + ' Completed results are retained; retry starts again from row 1.')
    } finally { setBusy(false) }
  }

  const resultRows = results.slice(page * pageSize, (page + 1) * pageSize).map(({ input, prediction }) => ({
    id: input.line_id, ...input, prediction,
  }))

  return <Panel title="Classify activities from CSV">
    <p>Upload a UTF-8 CSV with description and activity unit. Quantity and reporting date are optional. Up to {MAX_CSV_ROWS} rows, 2 MB. Review every suggestion before using a factor.</p>
    <form onSubmit={classify}>
      <fieldset disabled={busy || loadingFile} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="form-grid">
          <label>Activity CSV file<input type="file" accept=".csv,text/csv" onChange={selectFile} /></label>
          <div><button type="button" onClick={() => download('arrow-activity-template.csv', CSV_TEMPLATE)}>Download CSV template</button></div>
        </div>
        {rows.length > 0 && <p>{fileName} · {rows.length} validated rows. Quantity is retained for review; classification uses description and unit.</p>}
        {rows.length > 0 && results.length === 0 && <details><summary>Preview first {Math.min(rows.length, 10)} rows</summary>
          <DataTable resource={{ data: rows.slice(0, 10).map(row => ({ id: row.line_id, ...row })) }} columns={[
            { key: 'description', label: 'Description' }, { key: 'activity_value', label: 'Quantity' },
            { key: 'activity_unit', label: 'Unit' }, { key: 'reporting_date', label: 'Date' },
          ]} />
        </details>}
        <button className="primary" type="submit" disabled={!rows.length || busy || loadingFile}>Classify CSV</button>
      </fieldset>
    </form>
    {loadingFile && <p role="status">Reading CSV…</p>}
    {busy && <p role="status">Classifying {results.length} / {rows.length} rows…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {results.length > 0 && <>
      <p role="status">{results.length} of {rows.length} processed · {classified} category suggestions · {results.length - classified} abstained. All need human review.</p>
      <button type="button" onClick={() => download('arrow-classification-results.csv', exportResults(results))}>Download results CSV</button>
      <DataTable resource={{ data: resultRows }} columns={[
        { key: 'line_id', label: 'Row' },
        { key: 'description', label: 'Description' },
        { key: 'activity', label: 'Activity', render: r => [r.activity_value, r.activity_unit].filter(Boolean).join(' ') },
        { key: 'category', label: 'Category', render: r => r.prediction.category ?? 'Manual review required' },
        { key: 'confidence', label: 'Confidence (uncalibrated)', render: r => r.prediction.category && r.prediction.confidence != null ? (Number(r.prediction.confidence)*100).toFixed(1)+'%' : '—' },
        { key: 'scope', label: 'Scope', render: r => r.prediction.scope ?? '—' },
        { key: 'date', label: 'Date', render: r => r.prediction.reporting_date },
        { key: 'factors', label: 'Approved candidates', render: r => <details><summary>{r.prediction.factor_candidates?.length ?? 0} candidates</summary>
          {(r.prediction.factor_candidates ?? []).map(f => <p key={f.id}>{f.factor_name} · {f.factor_code} v{f.version} · {f.factor_value} {f.factor_unit} · {f.source_name}</p>)}
          <p>{r.prediction.reason}</p>
        </details> },
        { key: 'review', label: 'Review', render: r => <Link to="/factors?view=preview" state={{ preview: {
          description:r.description, activity_value:r.activity_value, activity_unit:r.activity_unit,
          category:r.prediction.category || '', reporting_date:r.prediction.reporting_date,
        } }}>Review factors</Link> },
      ]} />
      <div className="page-actions">
        <button type="button" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</button>
        <span>Page {page + 1} / {pageCount}</span>
        <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
      </div>
    </>}
  </Panel>
}
