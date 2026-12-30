import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { DataTable, Panel, RecordDetails, Status } from './AdminUi'
import CsvFactorPreview from './CsvFactorPreview'
import BiomassCsvCalculator from './BiomassCsvCalculator'
import { categories, shortlist, preview, biomassPreview, getBiomassNcv } from '../lib/factorPreview'

const today = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-') }
function download(data) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const link=document.createElement('a')
  link.href=url;link.download='arrow-DEMO-preview.json';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function Result({result,biomass=false}){
  return <div className="calculation-result">
    <Status warning>DEMO ONLY · {result.status}</Status>
    {biomass?<RecordDetails fields={[
      ['Energy',result.energy_MJ+' MJ'],
      ['Scope 1 · CH₄ + N₂O',result.scope1_kgCO2e+' kg CO₂e'],
      ['Separate biogenic memo (not Scope 1)',result.biogenic_kgCO2+' kg CO₂'],
      ['Source',result.source],
    ]}/>:<><p className="result"><strong>{result.result} {result.result_unit}</strong></p>
      <RecordDetails fields={[['Factor',result.factor_code+' v'+result.version],['Source',result.source_name],['Reference',result.source_reference],['Reporting date',result.reporting_date]]}/></>}
    <ul>{result.warnings.map(w=><li key={w}>{w}</li>)}</ul>
    <button type="button" onClick={()=>download(result)}>Download demo JSON</button>
  </div>
}
export function Biomass(){
  const [v,setV]=useState({fuel:'',quantity:'',unit:'MJ',ncv:'',ncvSource:'',day:today(),confirmed:false})
  const [result,setResult]=useState(null),[error,setError]=useState('')
  function update(e){const {name,value,checked,type}=e.target;setV(old=>({...old,[name]:type==='checkbox'?checked:value,confirmed:name==='confirmed'?checked:false}));setResult(null);setError('')}
  function run(e){e.preventDefault();setResult(null);setError('');try{setResult(calculateWithReferenceNCV({...v,confirmed:true}))}catch(err){setError(err.message)}}
  return <>
    <Panel title="Biomass combustion preview">
    <Status warning>Development preview only — not for official reporting</Status>
    <p>Separate biogenic CO₂ memo. Use a documented fuel class; no automatic conversion from kg without a fuel-specific NCV.</p>
    <form onSubmit={run}>
      <div className="form-grid" style={{gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',gap:'16px',marginBottom:'16px'}}>
        <label>Fuel class<select name="fuel" value={v.fuel} onChange={update} required><option value="">Choose fuel</option><option value="charcoal">Charcoal</option><option value="wood">Wood / firewood / eligible wood waste</option><option value="other">Other primary solid biomass</option></select></label>
        <label>Activity value<input name="quantity" inputMode="decimal" value={v.quantity} onChange={update} required /></label>
        <label>Activity unit<select name="unit" value={v.unit} onChange={update}><option>MJ</option><option>kg</option></select></label>
        <label>Reporting date<input type="date" name="day" value={v.day} onChange={update} required /></label>
        {v.unit==='kg'&&<><label>
    Net calorific value (MJ/kg)
    <input
        name="ncv"
        value={getBiomassNcv(v.fuel)?.value || ''}
        readOnly
    />
    <small>IPCC default NCV - demo only</small>
</label></>}
      </div>
      <button className="primary" >Calculate biomass preview</button>
    </form>
    {error&&<p role="alert" className="error">{error}</p>}{result&&<Result result={result} biomass/>}
    <p><a href="https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_2_Ch2_Stationary_Combustion.pdf" target="_blank" rel="noreferrer">IPCC combustion factors</a> · <a href="https://www.ipcc.ch/report/ar6/wg3/downloads/report/IPCC_AR6_WGIII_Annex-II.pdf" target="_blank" rel="noreferrer">GWP100</a> · <a href="https://ghgprotocol.org/calculation-tools-faq" target="_blank" rel="noreferrer">GHG Protocol reporting</a></p>
    </Panel>
    <BiomassCsvCalculator />
  </>
}
export default function FactorPreview({ factors }){
  const location=useLocation()
  const [mode,setMode]=useState('factor')
  const [scrollRequest,setScrollRequest]=useState(0)
  const navigationRef=useRef(null)
  const calculationRef=useRef(null)

  function scrollTo(target) {
    if (!target) return
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.focus({preventScroll:true})
    target.scrollIntoView({behavior:reduced?'auto':'smooth',block:'start'})
  }
  useEffect(()=>{
    if (scrollRequest) scrollTo(calculationRef.current)
  },[scrollRequest])
  const seed=location.state?.preview || {}
  const [filters,setFilters]=useState({query:seed.description||'',category:seed.category||'',unit:seed.activity_unit||'',day:seed.reporting_date||today(),status:'DRAFT'})
  const [quantity,setQuantity]=useState(seed.activity_value||'')
  const [selectedId,setSelectedId]=useState('')
  const [page,setPage]=useState(1)
  const [confirmed,setConfirmed]=useState(false),[result,setResult]=useState(null),[error,setError]=useState('')
  const matches=useMemo(()=>shortlist(factors,filters),[factors,filters])
  const pages=Math.max(1,Math.ceil(matches.length/40)),currentPage=Math.min(page,pages)
  const selected=matches.find(row=>String(row.id)===selectedId)
  function clear(){setConfirmed(false);setResult(null);setError('')}
  function selectFactor(row){setSelectedId(String(row.id));clear();setScrollRequest(old=>old+1)}
  function openBiomass(){setMode('biomass');scrollTo(navigationRef.current)}
  function change(e){const {name,value}=e.target;setFilters(old=>({...old,[name]:value}));setPage(1);setSelectedId('');clear()}
  function run(e){e.preventDefault();setResult(null);setError('');try{setResult(preview(selected,quantity,selected?.activity_unit,filters.day,true))}catch(err){setError(err.message)}}
  return <>
    <div ref={navigationRef} tabIndex={-1} style={{scrollMarginTop:'1rem'}}>
      <div className="panel">
        <div className="row-actions" role="group" aria-label="Preview type">
          <button type="button" className={mode==='factor'?'primary':''} aria-pressed={mode==='factor'} aria-controls="arrow-factor-preview" onClick={()=>setMode('factor')}>Factor search &amp; calculation</button>
          <button type="button" className={mode==='biomass'?'primary':''} aria-pressed={mode==='biomass'} aria-controls="arrow-biomass-preview" onClick={()=>setMode('biomass')}>Biomass combustion preview</button>
        </div>
      </div>
    </div>
    <div id="arrow-factor-preview" hidden={mode!=='factor'} style={{display:mode==='factor'?undefined:'none'}}>
    <CsvFactorPreview factors={factors} />
    <Panel title="Find a factor for development preview">
      <Status warning>Not for official reporting</Status>
      <p>Search the accessible factor library. Candidate matches are not approvals; select the correct product, method, unit and source manually.</p>
      <div className="form-grid">
        <label>Item or exact factor code<input name="query" value={filters.query} onChange={change} maxLength={500} placeholder="coconut, waste aluminum, diesel" /></label>
        <label>Category<select name="category" value={filters.category} onChange={change}><option value="">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Unit (exact)<input name="unit" value={filters.unit} onChange={change} placeholder="kg, MJ, m3, kWh" /></label>
        <label>Status<select name="status" value={filters.status} onChange={change}><option>DRAFT</option><option>APPROVED</option><option value="">All eligible</option></select></label>
        <label>Reporting date<input type="date" name="day" value={filters.day} onChange={change} required /></label>
      </div>
      <div className="row-actions"><p>{matches.length} candidates · Page {currentPage}/{pages}</p><button disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><button disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Next</button></div>
      <DataTable resource={{data:matches.slice((currentPage-1)*40,currentPage*40)}} empty="No compatible preview candidates. Refine the exact factor name, date or unit." columns={[
        {key:'factor_name',label:'Factor'},
        {key:'factor_code',label:'Code'},
        {key:'factor_value',label:'Value',render:r=>r.factor_value+' '+r.factor_unit},
        {key:'status',label:'Status',render:r=><Status warning={r.status==='DRAFT'}>{r.status}</Status>},
        {key:'source_name',label:'Source'},
        {key:'select',label:'Select',render:r=><button onClick={()=>selectFactor(r)}>{String(r.id)===selectedId?'Selected':'Select factor'}</button>},
      ]}/>
    </Panel>
    <div ref={calculationRef} tabIndex={-1} aria-label="Preview calculation" style={{scrollMarginTop:'1rem'}}>
    <Panel title="Preview calculation">
      <div className="row-actions">
        <button type="button" onClick={()=>scrollTo(navigationRef.current)}>Back to factor search</button>
        <button type="button" onClick={openBiomass}>Open biomass preview</button>
      </div>
      {!selected?<p>Select one factor from the shortlist.</p>:<>
        <RecordDetails fields={[['Factor',selected.factor_name],['Code',selected.factor_code+' v'+selected.version],['Status',selected.status],['Scope',selected.scope],['Factor',selected.factor_value+' '+selected.factor_unit],['Source',selected.source_name],['Reference',selected.source_reference],['Validity',(selected.valid_from||'unspecified')+' – '+(selected.valid_to||'unspecified')]]}/>
        <form onSubmit={run}><div className="form-grid"><label>Activity value<input value={quantity} onChange={e=>{setQuantity(e.target.value);clear()}} required inputMode="decimal" /></label><label>Activity unit<input value={selected.activity_unit} readOnly /></label></div>
          <button className="primary" disabled={!filters.day}>Calculate demo preview</button></form>
      </>}
      {error&&<p role="alert" className="error">{error}</p>}{result&&selected&&<Result result={result}/>}
    </Panel>
    </div>
    </div>
    <div id="arrow-biomass-preview" hidden={mode!=='biomass'} style={{display:mode==='biomass'?undefined:'none'}}>
      <Biomass/>
    </div>
  </>
}




function calculateWithReferenceNCV(input) {
    const reference = getBiomassNcv(input.fuel);

    return biomassPreview({
        ...input,
        ncv: reference?.value || '',
        ncvSource: reference?.source || ''
    });
}