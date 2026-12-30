export const MAX_CSV_ROWS = 500
export const MAX_CSV_BYTES = 2 * 1024 * 1024
export const BATCH_SIZE = 25
export const CSV_TEMPLATE = 'description,activity_value,activity_unit,reporting_date\r\nApple,10,kg,\r\nPineapple,5,kg,\r\nDiesel for generator,20,litre,\r\nCEB electricity bill,100,kWh,\r\n'

export function parseCsv(text) {
  const data = String(text).replace(/^\uFEFF/, '')
  const records = []
  let row = [], value = '', quoted = false, closed = false
  function field() { row.push(value); value = ''; closed = false }
  function record() { field(); if (row.some(cell => cell.trim() !== '')) records.push(row); row = [] }
  for (let i = 0; i < data.length; i++) {
    const ch = data[i]
    if (quoted) {
      if (ch === '"') {
        if (data[i + 1] === '"') { value += '"'; i++ }
        else { quoted = false; closed = true }
      } else value += ch
      continue
    }
    if (ch === ',') field()
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && data[i + 1] === '\n') i++
      record()
    } else if (ch === '"' && value === '' && !closed) quoted = true
    else if (ch === '"' || closed) throw new Error('Invalid CSV quoting near record ' + (records.length + 1))
    else value += ch
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.')
  if (row.length || value || closed) record()
  return records
}

const aliases = {
  description: ['description', 'item_description', 'item', 'product', 'product_name', 'item_name', 'name', 'activity_description'],
  activity_value: ['activity_value', 'quantity', 'amount', 'value', 'qty'],
  activity_unit: ['activity_unit', 'unit', 'units', 'uom'],
  reporting_date: ['reporting_date', 'date'],
}
const key = s => s.trim().toLowerCase().replace(/[\s-]+/g, '_')
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const dt = new Date(value + 'T00:00:00Z')
  return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === value
}

export function prepareCsv(text) {
  if (new TextEncoder().encode(text).length > MAX_CSV_BYTES) throw new Error('CSV exceeds the 2 MB limit.')
  const records = parseCsv(text)
  if (records.length < 2) throw new Error('CSV must contain a header and at least one activity.')
  if (records.length - 1 > MAX_CSV_ROWS) throw new Error('Maximum 500 activity rows per upload.')
  const header = records[0].map(key)
  const indices = {}
  for (const [field, names] of Object.entries(aliases)) {
    const matches = header.flatMap((h, i) => names.includes(h) ? [i] : [])
    if (matches.length > 1) throw new Error('Multiple columns match ' + field + '. Use only one.')
    indices[field] = matches[0] ?? -1
  }
  for (const f of ['description', 'activity_unit']) {
    if (indices[f] < 0) throw new Error('Required CSV column missing: ' + f)
  }
  return records.slice(1).map((row, i) => {
    const n = i + 2
    if (row.length !== header.length) throw new Error('Record ' + n + ': incorrect number of columns.')
    const get = f => (row[indices[f]] ?? '').trim()
    const description = get('description'), activity_unit = get('activity_unit')
    const activity_value = get('activity_value'), reporting_date = get('reporting_date')
    if (description.length < 2 || description.length > 500) throw new Error('Record ' + n + ': description must be 2–500 characters.')
    if (!activity_unit || activity_unit.length > 50) throw new Error('Record ' + n + ': unit must be 1–50 characters.')
    if (activity_value && (!/^\d+(?:\.\d+)?$/.test(activity_value) || !Number.isFinite(Number(activity_value)))) {
      throw new Error('Record ' + n + ': quantity must be a non-negative decimal (no thousands separators).')
    }
    if (reporting_date && !validDate(reporting_date)) throw new Error('Record ' + n + ': date must be a valid YYYY-MM-DD date.')
    return { line_id: 'csv-' + (i + 1), description, activity_unit, activity_value, reporting_date }
  })
}

export async function classifyCsvRows(rows, request, onChunk = () => {}) {
  for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
    const chunk = rows.slice(offset, offset + BATCH_SIZE)
    const items = chunk.map(({line_id, description, activity_unit, reporting_date}) => ({
      line_id, description, activity_unit, ...(reporting_date ? { reporting_date } : {}),
    }))
    const response = await request('/classifier/predict-batch', { method: 'POST', body: { items } })
    const result = response?.items
    const expected = new Set(items.map(r => r.line_id))
    if (!Array.isArray(result) || result.length !== chunk.length ||
        new Set(result.map(r => r.line_id)).size !== chunk.length ||
        result.some(r => !expected.has(r.line_id))) {
      throw new Error('Batch API returned missing, duplicate or unexpected row IDs.')
    }
    const byId = new Map(result.map(r => [r.line_id, r]))
    onChunk(chunk.map(input => ({ input, prediction: byId.get(input.line_id) })))
  }
}

// Quote CSV and neutralize spreadsheet formula prefixes in user-controlled values.
function csvCell(value) {
  let s = String(value ?? '')
  if (/^[\s\uFEFF]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s
  return '"' + s.replaceAll('"', '""') + '"'
}

export function exportResults(results) {
  const header = ['line_id','description','activity_value','activity_unit','reporting_date','category','confidence_uncalibrated_percent','scope','approved_candidate_count','approved_candidate_codes','reason','review_required','model_version']
  const rows = results.map(({ input, prediction: p }) => [
    input.line_id, input.description, input.activity_value, input.activity_unit,
    p.reporting_date ?? input.reporting_date, p.category ?? 'Manual review required',
    p.category && p.confidence != null ? (Number(p.confidence) * 100).toFixed(1) : '',
    p.scope, p.factor_candidates?.length ?? 0,
    (p.factor_candidates ?? []).map(f => f.factor_code + ' v' + f.version).join('; '),
    p.reason, 'true', p.model_version,
  ])
  return '\uFEFF' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
