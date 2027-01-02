// Only operate on the existing authenticated factor endpoints.
const reviewFields = [
  'id', 'factor_code', 'factor_name', 'version', 'status', 'category',
  'scope', 'activity_unit', 'factor_unit', 'factor_value', 'source_name',
  'source_reference', 'valid_from', 'valid_to', 'updated_at',
]

export function fingerprint(row) {
  return JSON.stringify(reviewFields.map((key) => row[key] ?? null))
}

export function reviewSnapshot(row) {
  if (row.status !== 'DRAFT' || !Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0) {
    throw new Error('Only valid DRAFT factor records can be selected.')
  }
  return { id: Number(row.id), code: row.factor_code, version: row.version, fingerprint: fingerprint(row) }
}

export async function approveReviewed({ request, selected, shouldStop = () => false, onProgress = () => {} }) {
  const result = { total: selected.length, approved: 0, stopped: false, error: null }
  if (!selected.length) return result
  const ids = new Set(selected.map((row) => row.id))
  if (ids.size !== selected.length) throw new Error('Duplicate selected IDs.')
  // Validate the snapshot against a new authenticated GET, before doing any writes.
  const current = await request('/factors')
  if (!Array.isArray(current)) throw new Error('Unexpected factor list response.')
  const fresh = new Map(current.map((row) => [Number(row.id), row]))
  for (const item of selected) {
    const row = fresh.get(item.id)
    if (!row || row.status !== 'DRAFT' || fingerprint(row) !== item.fingerprint) {
      throw new Error(`Factor ${item.code} v${item.version} changed or is no longer DRAFT. Reload and review again. No batch writes made.`)
    }
  }
  for (const item of selected) {
    if (shouldStop()) { result.stopped = true; break }
    try {
      await request(`/factors/${item.id}/approve`, { method: 'PATCH' })
      result.approved += 1
      onProgress({ ...result, current: item.code })
    } catch (error) {
      result.error = `${item.code} v${item.version}: ${error?.message || 'Request failed'}`
      result.stopped = true
      break
    }
  }
  return result
}
