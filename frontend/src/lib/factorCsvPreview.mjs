import {parseCsv} from './csvClassifier.mjs'
import {shortlist,preview,requiresSeparateFuelReview} from './factorPreview.js'
export const MAX_FACTOR_ROWS=100, MAX_FACTOR_BYTES=2*1024*1024, MAX_CANDIDATES=30
export const FACTOR_TEMPLATE='description,activity_value,activity_unit,reporting_date,category,factor_code,factor_version\r\nCoconut,10,kg,,food,,\r\nPineapple,5,kg,,food,,\r\nDiesel for generator,100,MJ,,diesel,IPCC_STATIONARY_DIESEL_AR6,1\r\n'
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const key=s=>s.trim().toLowerCase().replace(/[\s-]+/g,'_')
const aliases={description:['description','item','item_description','product','name'],activity_value:['activity_value','quantity','amount','value','qty'],activity_unit:['activity_unit','unit','uom'],reporting_date:['reporting_date','date'],category:['category'],factor_code:['factor_code'],factor_version:['factor_version','version']}
function validDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||s.startsWith('0000'))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s}
export function prepareFactorCsv(text){
 if(new TextEncoder().encode(text).length>MAX_FACTOR_BYTES)throw Error('CSV exceeds 2 MB.')
 const records=parseCsv(text)
 if(records.length<2)throw Error('CSV needs a header and at least one activity.')
 if(records.length-1>MAX_FACTOR_ROWS)throw Error('Maximum 100 activities per CSV.')
 const headers=records[0].map(key),ids={}
 for(const [field,names] of Object.entries(aliases)){
  const found=headers.flatMap((h,i)=>names.includes(h)?[i]:[])
  if(found.length>1)throw Error('Multiple columns match '+field)
  ids[field]=found[0]??-1
 }
 for(const f of ['activity_value','activity_unit'])if(ids[f]<0)throw Error('Missing required column: '+f)
 if(ids.description<0&&ids.factor_code<0)throw Error('Include description or factor_code.')
 return records.slice(1).map((row,i)=>{
  const fail=m=>{throw Error('Record '+(i+2)+': '+m)}
  if(row.length!==headers.length)fail('incorrect number of columns.')
  const input=Object.fromEntries(Object.keys(aliases).map(f=>[f,(row[ids[f]]??'').trim()]))
  if((!input.description&&!input.factor_code)||input.description.length>500||input.factor_code.length>150)fail('valid description or factor code required.')
  if(!/^\d+(?:\.\d+)?$/.test(input.activity_value)||input.activity_value.length>50)fail('quantity must be a non-negative decimal.')
  if(!input.activity_unit||input.activity_unit.length>50)fail('valid activity unit required.')
  if(input.factor_version&&(!input.factor_code||!/^\d+$/.test(input.factor_version)||!Number.isSafeInteger(Number(input.factor_version))||Number(input.factor_version)<1))fail('version requires a factor code and positive integer.')
  input.reporting_date ||= today()
  if(!validDate(input.reporting_date))fail('date must be valid YYYY-MM-DD.')
  return {id:'csv-'+(i+1),...input}
 })
}
export function findFactorCandidates(rows,factors,status=''){
 return rows.map(input=>{
  const initial=input.factor_code?factors.filter(f=>String(f.factor_code)===input.factor_code&&(!input.factor_version||Number(f.version)===Number(input.factor_version))):factors
  const options={explicitFactorCode:input.factor_code,explicitVersion:input.factor_version}
  const matches=shortlist(initial,{query:input.factor_code?'':input.description,category:input.category,unit:input.activity_unit,status,day:input.reporting_date,...options})
    .filter(f=>f.activity_unit===input.activity_unit)
  const candidates=matches.slice(0,MAX_CANDIDATES)
  const explicitId=input.factor_code&&input.factor_version&&matches.length===1?String(matches[0].id):''
  const issue=matches.length?'':initial.length===0?'Exact factor code/version not found in the accessible library.':
    input.factor_code&&initial.some(f=>requiresSeparateFuelReview(f,options))?'Biomass or blended fuel requires separate reporting; use the biomass preview for eligible solid biomass, or an explicit supported reference code/version.':
    'No eligible factor matches the item, category, exact unit, status and date.'
  return {input,candidates,count:matches.length,explicitId,issue}
 })
}
export function selectedFactor(row, selections){
 const id=Object.hasOwn(selections,row.input.id)?selections[row.input.id]:row.explicitId
 return row.candidates.find(f=>String(f.id)===String(id))
}
export function calculateFactorPreviews(rows,selections){
 return rows.map(row=>{
  const {input}=row
  const factor=selectedFactor(row,selections)
  if(!factor)return {input,error:row.issue||'No factor selected. Review and select one compatible candidate.'}
  try{return {input,result:preview(factor,input.activity_value,input.activity_unit,input.reporting_date,true,{explicitFactorCode:input.factor_code,explicitVersion:input.factor_version})}}
  catch(e){return {input,error:e.message||'Preview failed'}}
 })
}
function cell(v){let s=String(v??'');if(/^[\s\uFEFF]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
export function exportFactorPreviews(results){
 const headers=['line_id','description','activity_value','activity_unit','reporting_date','factor_code','factor_version','factor_status','category','scope','factor_value','factor_unit','result','result_unit','mode','source_name','source_reference','warnings','error']
 const out=results.map(({input,result:r,error})=>[input.id,input.description,input.activity_value,input.activity_unit,input.reporting_date,r?.factor_code??input.factor_code,r?.version??input.factor_version,r?.status,r?.category,r?.scope,r?.factor_value,r?.factor_unit,r?.result,r?.result_unit,r?'DEMO_ONLY':'ERROR',r?.source_name,r?.source_reference,r?.warnings?.join(' | '),error])
 return '\uFEFF'+[headers,...out].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'
}
