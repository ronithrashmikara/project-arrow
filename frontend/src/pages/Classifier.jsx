import '../arrow-workbench.css'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DataTable, PageHeader, Panel, RecordDetails, Status } from '../components/AdminUi'
import { request } from '../lib/api'
import CsvBatchClassifier from '../components/CsvBatchClassifier'

const initial = { description: '', activity_value: '', activity_unit: '', reporting_date: '' }
const pct = (value) => (Number(value) * 100).toFixed(1) + '%'

function ClassifierContent() {
  const [inputs, setInputs] = useState(initial)
  const [prediction, setPrediction] = useState(null)
  const [chosen, setChosen] = useState('')
  const [calculation, setCalculation] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = prediction?.factor_candidates.find((row) => String(row.id) === chosen)

  function update(event) {
    const { name, value } = event.target
    setInputs((old) => ({ ...old, [name]: value }))
    setPrediction(null)
    setChosen('')
    setCalculation(null)
    setError('')
  }

  async function classify(event) {
    event.preventDefault()
    setError('')
    setPrediction(null)
    setChosen('')
    setCalculation(null)
    setBusy(true)
    try {
      const body = { description: inputs.description, activity_unit: inputs.activity_unit }
      if (inputs.reporting_date) body.reporting_date = inputs.reporting_date
      const result = await request('/classifier/predict', { method: 'POST', body })
      setPrediction(result)
      // Keep explicit human selection, even for one approved suggestion.
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  async function calculate() {
    if (!selected) return
    setError('')
    setCalculation(null)
    setBusy(true)
    try {
      setCalculation(await request('/ghg/calculate', { method: 'POST', body: {
        activity_value: inputs.activity_value, activity_unit: inputs.activity_unit,
        reporting_date: prediction.reporting_date, factor_code: selected.factor_code,
        factor_version: selected.version,
      } }))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeader title="Smart classifier" description="AI-assisted activity classification and emission factor suggestions." />
    <CsvBatchClassifier />
    <Panel title="Classify an activity line">
      <p>English-language prototype trained on synthetic examples. Always review the actual activity and factor source; no record is automatically approved or saved.</p>
      <form onSubmit={classify}>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="form-grid">
            <label>Item description<input name="description" maxLength={500} required value={inputs.description} onChange={update} placeholder="CEB electricity monthly bill" /></label>
            <label>Activity value<input name="activity_value" type="number" min="0" step="any" required value={inputs.activity_value} onChange={update} /></label>
            <label>Activity unit<input name="activity_unit" maxLength={50} required value={inputs.activity_unit} onChange={update} placeholder="kWh" /></label>
            <label>Reporting date (today if blank)<input name="reporting_date" type="date" value={inputs.reporting_date} onChange={update} /></label>
          </div>
          <button className="primary" disabled={busy}>Predict category</button>
        </fieldset>
      </form>
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </Panel>
    {prediction && <>
      <Panel title="AI prediction">
        <RecordDetails fields={[
          ['Category', prediction.category ?? 'Manual review required'],
          ['Top model suggestion', prediction.category ? prediction.suggested_category : 'Not accepted'],
          ['Confidence score (uncalibrated)', prediction.category && prediction.confidence != null ? pct(prediction.confidence) : 'Not applicable'],
          ['Potential scope', prediction.scope],
          ['Model', prediction.model_version],
          ['Reporting date', prediction.reporting_date],
        ]}/>
        <Status warning>Human review required</Status>
        <p>{prediction.reason}</p>
        <p><Link to="/factors?view=preview" state={{preview:{...inputs,category:prediction.category||'',reporting_date:prediction.reporting_date}}}>Review related draft factors in development preview</Link></p>
        {!prediction.category && <Link to="/factors">Review factors manually</Link>}
        {prediction.category && prediction.alternatives?.length > 0 && <p>Alternatives: {prediction.alternatives.map((item) => `${item.category} (${pct(item.confidence)})`).join(' · ')}</p>}
      </Panel>
      <Panel title="Compatible approved factors">
        <DataTable resource={{ data: prediction.factor_candidates }} empty="No compatible approved factor. Review the description, unit, date and factor library." columns={[
          { key: 'factor_name', label: 'Factor' },
          { key: 'factor_code', label: 'Code' },
          { key: 'version', label: 'Version' },
          { key: 'factor_value', label: 'Value', render: (row) => `${row.factor_value} ${row.factor_unit}` },
          { key: 'source', label: 'Source', render: (row) => <details><summary>{row.source_name || 'Source notes'}</summary><p>{row.source_reference}</p></details> },
          { key: 'select', label: 'Select', render: (row) => <button disabled={busy} onClick={() => { setChosen(String(row.id)); setCalculation(null) }}>{String(row.id) === chosen ? 'Selected' : 'Select factor'}</button> },
        ]}/>
        {selected && <>
          <p>Selected: {selected.factor_code} v{selected.version}. Check the source, scope and applicability before calculating.</p>
          <button className="primary" disabled={busy} onClick={calculate}>Confirm factor and calculate</button>
        </>}
        {calculation && <p role="status" className="success"><strong>{calculation.emissions_kg_co2e} kg CO₂e</strong> · {calculation.factor_code} v{calculation.factor_version}</p>}
      </Panel>
    </>}
  </>
}


export default function Classifier() {
  return (
    <div className="arrow-workbench">
      <ClassifierContent />
    </div>
  )
}
