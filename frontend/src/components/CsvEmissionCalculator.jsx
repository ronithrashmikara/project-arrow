import { useState } from 'react'
import { Panel, DataTable, Status } from './AdminUi'
import { request } from '../lib/api'
import { MAX_CALC_ROWS, MAX_CALC_BYTES, prepareCalculationCsv, calculationTemplate, approvedCatalogue, calculateCsvRows, exportCalculations } from '../lib/csvEmissionCalculator.mjs'

function download(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),500)
}
export default function CsvEmissionCalculator({factors}){
  const [rows,setRows]=useState([]),[name,setName]=useState(''),[results,setResults]=useState([])
  const [busy,setBusy]=useState(false),[reading,setReading]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0)
  const approved=factors.filter(f=>f.status==='APPROVED')
  const successes=results.filter(r=>r.result).length
  const pageSize=20,pages=Math.max(1,Math.ceil(results.length/pageSize))
  async function selectFile(event){
    const file=event.target.files?.[0]
    setName(file?.name??'');setRows([]);setResults([]);setPage(0);setError('')
    if(!file)return
    setReading(true)
    try{
      if(!file.name.toLowerCase().endsWith('.csv'))throw new Error('Choose a .csv file.')
      if(file.size>MAX_CALC_BYTES)throw new Error('CSV exceeds 2 MB.')
      setRows(prepareCalculationCsv(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())))
    }catch(e){setError(e.message||'Could not read CSV.')}
    finally{setReading(false)}
  }
  async function calculate(event){
    event.preventDefault()
    if(busy||reading||!rows.length)return
    setBusy(true);setResults([]);setError('');setPage(0)
    try{await calculateCsvRows(rows,factors,request,r=>setResults(old=>[...old,r]))}
    catch(e){setError(e.message+' Completed results are retained. Retry starts from row 1.')}
    finally{setBusy(false)}
  }
  const view=results.slice(page*pageSize,(page+1)*pageSize).map(r=>({id:r.input.id,...r}))
  return <Panel title="Calculate emissions from CSV">
    <p>Upload a CSV with quantity, unit and an explicit approved factor code. Date and version may be blank for the server default date and latest valid version. Maximum {MAX_CALC_ROWS} rows. Test calculations only; nothing is automatically saved or approved.</p>
    <div className="row-actions">
      <button type="button" disabled={!approved.length} onClick={()=>download('arrow-emission-calculation-template.csv',calculationTemplate(factors))}>Download calculation template</button>
      <button type="button" disabled={!approved.length} onClick={()=>download('arrow-approved-factors.csv',approvedCatalogue(factors))}>Download approved factor codes</button>
    </div>
    {!approved.length&&<p className="error">No approved factors available. Review the factor library first.</p>}
    <form onSubmit={calculate}>
      <fieldset disabled={busy||reading} style={{border:0,padding:0,minWidth:0,margin:0}}>
        <label>Activity CSV file<input type="file" accept=".csv,text/csv" onChange={selectFile}/></label>
        {rows.length>0&&<><p>{name} · {rows.length} validated activities.</p>
          <details><summary>Preview first {Math.min(10,rows.length)} rows</summary>
            <DataTable resource={{data:rows.slice(0,10)}} columns={[
              {key:'description',label:'Description'},{key:'activity_value',label:'Quantity'},{key:'activity_unit',label:'Unit'},{key:'factor_code',label:'Factor code'},{key:'factor_version',label:'Version'},{key:'reporting_date',label:'Date'},
            ]}/>
          </details>
          <p>Review the selected factor codes, units, source and applicability before calculating.</p>
        </>}
        <button className="primary" type="submit" disabled={!rows.length||!approved.length||busy||reading}>Calculate CSV emissions</button>
      </fieldset>
    </form>
    {reading&&<p role="status">Reading CSV…</p>}
    {busy&&<p role="status">Processed {results.length} / {rows.length} rows…</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {results.length>0&&<>
      <p role="status">{results.length}/{rows.length} processed · {successes} successful · {results.length-successes} failed.</p>
      <button type="button" onClick={()=>download('arrow-emissions-results.csv',exportCalculations(results))}>Download emissions results CSV</button>
      <DataTable resource={{data:view}} columns={[
        {key:'id',label:'Row'},{key:'description',label:'Activity',render:r=>r.input.description||'—'},
        {key:'quantity',label:'Quantity',render:r=>r.input.activity_value+' '+r.input.activity_unit},
        {key:'factor',label:'Factor',render:r=>r.input.factor_code+(r.result?' v'+r.result.factor_version:'')},
        {key:'emissions',label:'kg CO₂e',render:r=>r.result?.emissions_kg_co2e??'—'},
        {key:'status',label:'Status',render:r=><Status warning={!r.result}>{r.result?'Calculated':'Failed'}</Status>},
        {key:'details',label:'Details',render:r=>r.result?<details><summary>{r.result.source_name||'Calculation trace'}</summary><p>{r.result.factor_value} {r.result.factor_unit} · {r.result.reporting_date}</p><p>{r.result.source_reference}</p></details>:r.error},
      ]}/>
      <div className="row-actions"><button type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}/{pages}</span><button type="button" disabled={page+1>=pages} onClick={()=>setPage(p=>p+1)}>Next</button></div>
    </>}
  </Panel>
}
