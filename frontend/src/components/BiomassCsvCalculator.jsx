import { useState } from 'react'
import { Panel, DataTable, Status } from './AdminUi'
import { MAX_BIOMASS_BYTES, MAX_BIOMASS_ROWS, BIOMASS_TEMPLATE, prepareBiomassCsv, calculateBiomassRows, exportBiomass } from '../lib/biomassCsv.mjs'
function download(name,content){
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),500)
}
export default function BiomassCsvCalculator(){
  const [rows,setRows]=useState([]),[results,setResults]=useState([]),[error,setError]=useState('')
  const [name,setName]=useState(''),[reading,setReading]=useState(false),[page,setPage]=useState(0)
  const pages=Math.max(1,Math.ceil(results.length/20)),successes=results.filter(r=>r.result).length
  async function selectFile(e){
    const file=e.target.files?.[0]
    setRows([]);setResults([]);setError('');setName(file?.name??'');setPage(0)
    if(!file)return
    setReading(true)
    try{
      if(!file.name.toLowerCase().endsWith('.csv'))throw new Error('Choose a .csv file.')
      if(file.size>MAX_BIOMASS_BYTES)throw new Error('CSV exceeds 2 MB.')
      setRows(prepareBiomassCsv(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())))
    }catch(err){setError(err.message||'Could not read CSV.')}
    finally{setReading(false)}
  }
  function run(e){
    e.preventDefault()
    if(!rows.length||reading)return
    setResults(calculateBiomassRows(rows));setPage(0);setError('')
  }
  return <Panel title="Calculate biomass from CSV">
    <Status warning>DEMO ONLY — not for official reporting</Status>
    <p>Use wood, charcoal, or other primary solid biomass only for eligible commercial/institutional stationary combustion. Automatic IPCC reference NCV for kg; no NCV conversion for MJ. Maximum {MAX_BIOMASS_ROWS} rows. Biogenic CO₂ is a separate memo; never add it to Scope 1.</p>
    <form onSubmit={run}>
      <fieldset disabled={reading} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className="form-grid"><label>Biomass CSV file<input type="file" accept=".csv,text/csv" onChange={selectFile}/></label><div><button type="button" onClick={()=>download('arrow-biomass-template.csv',BIOMASS_TEMPLATE)}>Download biomass template</button></div></div>
        {rows.length>0&&<p>{name} · {rows.length} rows. Review the fuel category and activity before calculating.</p>}
        <button className="primary" type="submit" disabled={!rows.length||reading}>Calculate biomass CSV preview</button>
      </fieldset>
    </form>
    {reading&&<p role="status">Reading CSV…</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {results.length>0&&<>
      <p role="status">{successes} of {results.length} calculated · {results.length-successes} failed. Demo results only.</p>
      <button type="button" onClick={()=>download('arrow-biomass-demo-results.csv',exportBiomass(results))}>Download biomass results CSV</button>
      <DataTable resource={{data:results.slice(page*20,(page+1)*20).map(r=>({id:r.input.id,...r}))}} columns={[
        {key:'id',label:'Row'},{key:'fuel',label:'Fuel',render:r=>r.input.fuelInput},
        {key:'activity',label:'Activity',render:r=>r.input.quantity+' '+r.input.unit},
        {key:'ncv',label:'NCV (MJ/kg)',render:r=>r.result?.ncv??'—'},
        {key:'energy',label:'Energy (MJ)',render:r=>r.result?.energy_MJ??'—'},
        {key:'scope1',label:'Scope 1 kg CO₂e',render:r=>r.result?.scope1_kgCO2e??'—'},
        {key:'memo',label:'Biogenic kg CO₂ (memo)',render:r=>r.result?.biogenic_kgCO2??'—'},
        {key:'status',label:'Details',render:r=>r.result?<details><summary>Demo only</summary><p>{r.result.ncv_source}</p><p>{r.result.source}</p><ul>{r.result.warnings.map(w=><li key={w}>{w}</li>)}</ul></details>:r.error},
      ]}/>
      <div className="row-actions"><button type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}/{pages}</span><button type="button" disabled={page+1>=pages} onClick={()=>setPage(p=>p+1)}>Next</button></div>
    </>}
  </Panel>
}
