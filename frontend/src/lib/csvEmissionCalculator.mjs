import { parseCsv } from './csvClassifier.mjs'

export const MAX_CALC_ROWS=100
export const MAX_CALC_BYTES=2*1024*1024
const fields=['description','activity_value','activity_unit','factor_code','factor_version','reporting_date']
const aliases={description:['description','item','item_description'],activity_value:['activity_value','quantity','amount','value'],activity_unit:['activity_unit','unit','uom'],factor_code:['factor_code','approved_factor_code'],factor_version:['factor_version','version'],reporting_date:['reporting_date','date']}
const key=s=>s.trim().toLowerCase().replace(/[\s-]+/g,'_')
function validDate(s){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||s.startsWith('0000')) return false
  const d=new Date(s+'T00:00:00Z')
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s
}
export function prepareCalculationCsv(text){
  if(new TextEncoder().encode(text).length>MAX_CALC_BYTES) throw new Error('CSV exceeds 2 MB.')
  const records=parseCsv(text)
  if(records.length<2) throw new Error('CSV requires a header and at least one activity.')
  if(records.length-1>MAX_CALC_ROWS) throw new Error('Maximum 100 calculation rows per file.')
  const header=records[0].map(key), indexes={}
  for(const f of fields){
    const matches=header.flatMap((h,i)=>aliases[f].includes(h)?[i]:[])
    if(matches.length>1) throw new Error('Multiple columns match '+f)
    indexes[f]=matches[0]??-1
  }
  for(const f of ['activity_value','activity_unit','factor_code']) if(indexes[f]<0) throw new Error('Required column missing: '+f)
  return records.slice(1).map((r,i)=>{
    const n=i+2, fail=m=>{throw new Error('Record '+n+': '+m)}
    if(r.length!==header.length) fail('incorrect number of columns.')
    const input=Object.fromEntries(fields.map(f=>[f,(r[indexes[f]]??'').trim()]))
    if(!/^\d+(?:\.\d+)?$/.test(input.activity_value)||input.activity_value.length>50||!Number.isFinite(Number(input.activity_value))) fail('quantity must be a non-negative decimal.')
    if(!input.activity_unit||input.activity_unit.length>50) fail('unit must be 1–50 characters.')
    if(!input.factor_code||input.factor_code.length>150) fail('explicit factor code required (maximum 150 characters).')
    if(input.description.length>500) fail('description exceeds 500 characters.')
    if(input.factor_version&&(!/^\d+$/.test(input.factor_version)||!Number.isSafeInteger(Number(input.factor_version))||Number(input.factor_version)<1)) fail('version must be a positive integer or blank.')
    if(input.reporting_date&&!validDate(input.reporting_date)) fail('date must be a valid YYYY-MM-DD date.')
    return {id:'csv-'+(i+1),...input}
  })
}
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function cell(v){
  let s=String(v??'')
  if(/^[\s\uFEFF]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s
  return '"'+s.replaceAll('"','""')+'"'
}
const csv=(header,rows)=>'\uFEFF'+[header,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'
export function calculationTemplate(factors){
  const day=today()
  const sorted=factors.filter(f=>f.status==='APPROVED'&&(!f.valid_from||f.valid_from<=day)&&(!f.valid_to||f.valid_to>=day)).sort((a,b)=>b.version-a.version)
  const seen=new Set(), examples=[]
  for(const f of sorted){
    if(seen.has(f.factor_code))continue
    seen.add(f.factor_code)
    examples.push([f.factor_name,'1',f.activity_unit,f.factor_code,f.version,day])
    if(examples.length===5)break
  }
  // If no date-valid factors, header only. Never fabricate a code or use a draft.
  return csv(fields,examples)
}
export function approvedCatalogue(factors){
  return csv(['factor_code','factor_version','factor_name','activity_unit','factor_value','factor_unit','scope','valid_from','valid_to','source_name'],factors.filter(f=>f.status==='APPROVED').map(f=>[f.factor_code,f.version,f.factor_name,f.activity_unit,f.factor_value,f.factor_unit,f.scope,f.valid_from,f.valid_to,f.source_name]))
}
export async function calculateCsvRows(rows,factors,request,onRow=()=>{}){
  const approved=factors.filter(f=>f.status==='APPROVED')
  for(const input of rows){
    const allowed=approved.some(f=>f.factor_code===input.factor_code&&(!input.factor_version||Number(input.factor_version)===Number(f.version)))
    if(!allowed){onRow({input,error:'Factor code/version is not in the accessible approved library.'});continue}
    try{
      const body={activity_value:input.activity_value,activity_unit:input.activity_unit,factor_code:input.factor_code}
      if(input.reporting_date)body.reporting_date=input.reporting_date
      if(input.factor_version)body.factor_version=Number(input.factor_version)
      const result=await request('/ghg/calculate',{method:'POST',body})
      if(!result||result.factor_code!==input.factor_code||result.emissions_kg_co2e==null||result.factor_version==null||(input.factor_version&&Number(result.factor_version)!==Number(input.factor_version)))throw new Error('Unexpected calculation response.')
      onRow({input,result})
    }catch(error){
      // The server remains authoritative. Do not retry auth/network failures automatically.
      const message=error?.message||'Calculation failed.'
      onRow({input,error:message})
      if(error instanceof TypeError || /not authorized|authentication|unauthorized|forbidden|token expired|multi-factor|failed to fetch|network error|request failed \((401|403|429|5\d\d)\)/i.test(message))throw new Error('Batch stopped: '+message)
    }
  }
}
export function exportCalculations(results){
  return csv(['line_id','description','activity_value','input_activity_unit','reporting_date','factor_code','factor_version','status','emissions_kg_co2e','converted_activity_value','converted_activity_unit','factor_value','factor_unit','source_name','source_reference','valid_from','valid_to','error'],results.map(({input,result:r,error})=>[
    input.id,input.description,input.activity_value,input.activity_unit,r?.reporting_date??input.reporting_date,input.factor_code,r?.factor_version??input.factor_version,r?'SUCCESS':'ERROR',r?.emissions_kg_co2e,r?.converted_activity_value,r?.activity_unit,r?.factor_value,r?.factor_unit,r?.source_name,r?.source_reference,r?.valid_from,r?.valid_to,error
  ]))
}
