import {useMemo,useState} from 'react'
import {Panel,DataTable,Status} from './AdminUi'
import {MAX_FACTOR_ROWS,MAX_FACTOR_BYTES,FACTOR_TEMPLATE,prepareFactorCsv,findFactorCandidates,selectedFactor,calculateFactorPreviews,exportFactorPreviews} from '../lib/factorCsvPreview.mjs'
function download(name,text){
 const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),500)
}
export default function CsvFactorPreview({factors}){
 const [rows,setRows]=useState([]),[selections,setSelections]=useState({}),[results,setResults]=useState([])
 const [name,setName]=useState(''),[status,setStatus]=useState(''),[error,setError]=useState(''),[reading,setReading]=useState(false),[page,setPage]=useState(0)
 const matches=useMemo(()=>findFactorCandidates(rows,factors,status),[rows,factors,status])
 const pages=Math.max(1,Math.ceil(matches.length/15)),success=results.filter(r=>r.result).length
 const resultById=new Map(results.map(r=>[r.input.id,r]))
 async function selectFile(e){
  const file=e.target.files?.[0]
  setRows([]);setSelections({});setResults([]);setPage(0);setName(file?.name??'');setError('')
  if(!file)return
  setReading(true)
  try{
   if(!file.name.toLowerCase().endsWith('.csv'))throw Error('Choose a .csv file.')
   if(file.size>MAX_FACTOR_BYTES)throw Error('CSV exceeds 2 MB.')
   setRows(prepareFactorCsv(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())))
  }catch(e){setError(e.message||'Could not read CSV.')}
  finally{setReading(false)}
 }
 function run(){setResults(calculateFactorPreviews(matches,selections));setError('')}
 function choose(id,value){setSelections(old=>({...old,[id]:value}));setResults([])}
 const chosen=matches.filter(r=>selectedFactor(r,selections)).length
 return <Panel title="Find factors and calculate from CSV">
  <Status warning>Development preview only — not for official reporting</Status>
  <p>Upload up to {MAX_FACTOR_ROWS} activities. Search by description or exact factor code; choose a compatible candidate for each row, review source and scope, then calculate. An explicit code and version may prefill a unique match. Draft factors remain draft.</p>
  <div className="form-grid">
   <label>Activity CSV file<input type="file" accept=".csv,text/csv" disabled={reading} onChange={selectFile}/></label>
   <label>Factor status<select value={status} onChange={e=>{setStatus(e.target.value);setSelections({});setResults([]);setPage(0)}}><option value="">All eligible</option><option>DRAFT</option><option>APPROVED</option></select></label>
   <div><button type="button" onClick={()=>download('arrow-factor-preview-template.csv',FACTOR_TEMPLATE)}>Download CSV template</button></div>
  </div>
  {reading&&<p role="status">Reading file…</p>}
  {error&&<p role="alert" className="error">{error}</p>}
  {rows.length>0&&<>
   <p>{name} · {rows.length} activities · {chosen} selected. Candidate lists are limited to 30; use the exact code/version to refine.</p>
   <DataTable resource={{data:matches.slice(page*15,(page+1)*15).map(r=>({id:r.input.id,...r}))}} columns={[
    {key:'id',label:'Row'},{key:'description',label:'Item',render:r=>r.input.description||r.input.factor_code},
    {key:'activity',label:'Activity',render:r=>r.input.activity_value+' '+r.input.activity_unit},
    {key:'candidate',label:'Factor selection',render:r=><>
     <select aria-label={'Select factor for '+r.input.id} value={selectedFactor(r,selections)?.id??''} onChange={e=>choose(r.input.id,e.target.value)}>
       <option value="">Choose from {r.count} candidates</option>
       {r.candidates.map(f=><option key={f.id} value={f.id}>{f.factor_name} · {f.factor_code} v{f.version} · {f.status}</option>)}
     </select>
     {r.issue&&<small role="status">{r.issue}</small>}
     {selectedFactor(r,selections)&&<details><summary>Review selected source</summary><p>{selectedFactor(r,selections).factor_unit} · {selectedFactor(r,selections).factor_value} · Scope {selectedFactor(r,selections).scope}</p><p>{selectedFactor(r,selections).source_name}</p><p>{selectedFactor(r,selections).source_reference}</p></details>}
    </>},
    {key:'result',label:'Demo result',render:r=>{const v=resultById.get(r.input.id);return v?.result?<><Status warning>{v.result.status}</Status> <strong>{v.result.result} {v.result.result_unit}</strong></>:v?.error??'—'}},
   ]}/>
   <div className="row-actions"><button type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}/{pages}</span><button type="button" disabled={page+1>=pages} onClick={()=>setPage(p=>p+1)}>Next</button></div>
   <p>Confirm source, geography, calculation boundary, scope and date suitability before using any demo result.</p>
   <button type="button" className="primary" disabled={!chosen} onClick={run}>Calculate selected CSV previews</button>
   {results.length>0&&<><p role="status">{success} demo calculations · {results.length-success} unselected/failed.</p><button type="button" onClick={()=>download('arrow-factor-demo-results.csv',exportFactorPreviews(results))}>Download demo results CSV</button></>}
  </>}
 </Panel>
}
