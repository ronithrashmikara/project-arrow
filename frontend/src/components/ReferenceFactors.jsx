import { useState } from 'react'
import { DataTable, Panel, Status } from './AdminUi'
import { request } from '../lib/api'
import { useResource } from '../lib/useResource'

export default function ReferenceFactors({ factors, onImported }) {
  const catalog = useResource('/factors/reference-catalog')
  const [pending, setPending] = useState(null)
  const [message, setMessage] = useState(null)
  const [importedKeys, setImportedKeys] = useState([])
  const key = (row) => `${row.factor_code}:${row.version}`
  const rows = (catalog.data ?? []).map((row) => ({ ...row, id: key(row) }))

  async function importDraft(row) {
    setPending(row.id)
    setMessage(null)
    const payload = { ...row, status: 'DRAFT' }
    delete payload.id
    try {
      const created = await request('/factors', { method: 'POST', body: payload })
      setImportedKeys((previous) => [...previous, row.id])
      setMessage({ text: 'Imported as draft. Review the source and validity before approval.' })
      onImported(created)
    } catch (error) {
      setMessage({ error: true, text: error.message })
    } finally {
      setPending(null)
    }
  }

  return (
    <Panel title="Source-backed reference catalog">
      <p>Historical Sri Lankan electricity factors and IPCC international stationary-fuel defaults. Import one as a draft; review before approving. The grid factors cover CO₂ only. Do not use stationary factors for vehicles. Scope 3 local factors still require source verification.</p>
      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : ''}>{message.text}</p>}
      <DataTable resource={{ ...catalog, data: rows }} empty="No reference candidates available." columns={[
        { key: 'factor_name', label: 'Reference factor' },
        { key: 'scope', label: 'Scope' },
        { key: 'factor_value', label: 'Value', render: (row) => `${row.factor_value} ${row.factor_unit}` },
        { key: 'source_name', label: 'Source / version', render: (row) => `${row.source_name} · v${row.version}` },
        { key: 'valid_from', label: 'Applicability', render: (row) => row.valid_from ? `${row.valid_from} – ${row.valid_to}` : 'Default; review applicability' },
        { key: 'source_reference', label: 'Method / source', render: (row) => <details><summary>Source notes</summary><p>{row.source_reference}</p></details> },
        { key: 'import', label: 'Action', render: (row) => {
          const exists = factors.some((factor) => key(factor) === row.id) || importedKeys.includes(row.id)
          return exists ? <Status>In library</Status> : <button disabled={pending !== null}
            onClick={() => importDraft(row)}>Import draft</button>
        } },
      ]} />
    </Panel>
  )
}
