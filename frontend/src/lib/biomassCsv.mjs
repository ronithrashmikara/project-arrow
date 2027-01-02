import { parseCsv } from './csvClassifier.mjs'
import { biomassPreview, getBiomassNcv } from './factorPreview.js'

export const MAX_BIOMASS_ROWS=100
export const MAX_BIOMASS_BYTES=2*1024*1024
export const BIOMASS_TEMPLATE='fuel,activity_value,activity_unit,reporting_date\r\nwood,100,kg,\r\ncharcoal,25,kg,\r\nother,50,kg,\r\nwood,450,MJ,\r\n'
const fuelAliases=new Map([['wood','wood'],['firewood','wood'],['wood waste','wood'],['charcoal','charcoal'],['other','other'],['other primary solid biomass','other']])
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const key=s=>s.trim().toLowerCase().replace(/[\s-]+/g,'_')
export function prepareBiomassCsv(text){
  if(new TextEncoder().encode(text).length>MAX_BIOMASS_BYTES)throw new Error('CSV exceeds 2 MB.')
  const rows=parseCsv(text)
  if(rows.length<2)throw new Error('CSV needs a header and at least one row.')
  if(rows.length-1>MAX_BIOMASS_ROWS)throw new Error('Maximum 100 biomass rows.')
  const aliases={fuel:['fuel','fuel_class'],quantity:['activity_value','quantity','amount'],unit:['activity_unit','unit'],day:['reporting_date','date']}
  const header=rows[0].map(key),indices={}
  for(const [name,options] of Object.entries(aliases)){
    const hits=header.flatMap((h,i)=>options.includes(h)?[i]:[])
    if(hits.length>1)throw new Error('Multiple columns match '+name)
    indices[name]=hits[0]??-1
  }
  for(const f of ['fuel','quantity','unit'])if(indices[f]<0)throw new Error('Missing column: '+f)
  return rows.slice(1).map((r,i)=>{
    if(r.length!==header.length)throw new Error('Record '+(i+2)+': incorrect column count.')
    const get=f=>(r[indices[f]]??'').trim()
    const fuelInput=get('fuel'),quantity=get('quantity'),unit=get('unit'),day=get('day')||today()
    return {id:'csv-'+(i+1),fuelInput,quantity,unit,day}
  })
}
export function calculateBiomassRows(rows){
  return rows.map(input=>{
    try{
      const fuel=fuelAliases.get(input.fuelInput.toLowerCase().replace(/\s+/g,' '))
      if(!fuel)throw new Error('Choose wood/firewood, charcoal, or other primary solid biomass explicitly.')
      const reference=getBiomassNcv(fuel)
      return {input,result:biomassPreview({fuel,quantity:input.quantity,unit:input.unit,day:input.day,ncv:reference?.value||'',ncvSource:reference?.source||'',confirmed:true})}
    }catch(e){return {input,error:e.message||'Calculation failed'}}
  })
}
function cell(v){
 let s=String(v??'')
 if(/^[\s\uFEFF]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s
 return '"'+s.replaceAll('"','""')+'"'
}
export function exportBiomass(results){
 const header=['line_id','fuel','activity_value','activity_unit','reporting_date','status','energy_MJ','ncv_MJ_per_kg','ncv_source','scope1_kgCO2e','biogenic_kgCO2_memo','scope1_factor_kgCO2e_per_MJ','biogenic_factor_kgCO2_per_MJ','source','warnings','error']
 const rows=results.map(({input,result:r,error})=>[input.id,input.fuelInput,input.quantity,input.unit,input.day,r?'DEMO_ONLY':'ERROR',r?.energy_MJ,r?.ncv,r?.ncv_source,r?.scope1_kgCO2e,r?.biogenic_kgCO2,r?.scope1_factor_kgCO2e_per_MJ,r?.biogenic_factor_kgCO2_per_MJ,r?.source,r?.warnings?.join(' | '),error])
 return '\uFEFF'+[header,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'
}
