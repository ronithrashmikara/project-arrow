import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareFactorCsv,findFactorCandidates,calculateFactorPreviews,exportFactorPreviews,FACTOR_TEMPLATE} from '../src/lib/factorCsvPreview.mjs'
const base={id:1,factor_code:'A',factor_name:'Apple',category:'food',scope:3,status:'DRAFT',version:1,activity_unit:'kg',factor_unit:'kgCO2e/kg',factor_value:'2',source_name:'Test fixture'}
const apple2={...base,id:2,factor_code:'B',status:'APPROVED',factor_value:'3'}
test('template parses and limits',()=>{assert.equal(prepareFactorCsv(FACTOR_TEMPLATE).length,3);assert.throws(()=>prepareFactorCsv('description,quantity,unit\n'+'Apple,1,kg\n'.repeat(101)));assert.throws(()=>prepareFactorCsv('description,quantity,unit\nApple,-1,kg'))})
test('description matches both but never silently picks first',()=>{const rows=findFactorCandidates(prepareFactorCsv('description,quantity,unit\nApple,5,kg'),[base,apple2]);assert.equal(rows[0].count,2);assert.ok(calculateFactorPreviews(rows,{})[0].error);assert.equal(calculateFactorPreviews(rows,{'csv-1':'1'})[0].result.result,'10')})
test('explicit code and version maps uniquely to draft demo',()=>{const rows=findFactorCandidates(prepareFactorCsv('factor_code,version,quantity,unit\nA,1,5,kg'),[base,apple2]);const r=calculateFactorPreviews(rows,{})[0].result;assert.equal(r.official,false);assert.equal(r.persisted,false);assert.equal(r.status,'DRAFT')})
test('unit, status, validity and duplicate code guard',()=>{const [input]=prepareFactorCsv('factor_code,version,quantity,unit,date\nA,1,5,kg,2026-12-30');assert.equal(findFactorCandidates([input],[base],'APPROVED')[0].count,0);assert.equal(findFactorCandidates([input],[{...base,valid_to:'2025-01-01'}])[0].count,0);assert.equal(findFactorCandidates([{...input,activity_unit:'litre'}],[base])[0].count,0);assert.equal(findFactorCandidates([input],[base,{...base,id:3}])[0].explicitId,'')})
test('biomass is excluded and no wrong unit conversion',()=>{const [input]=prepareFactorCsv('factor_code,version,quantity,unit\nA,1,5,kg');assert.equal(findFactorCandidates([input],[{...base,factor_name:'Charcoal',category:'fuel',scope:1}])[0].count,0)})
test('export preserves actual unit and neutralizes formula strings',()=>{const [input]=prepareFactorCsv('description,factor_code,version,quantity,unit\n=1+1,A,1,5,kg');const rows=findFactorCandidates([input],[{...base,factor_unit:'kgCO2/kg'}]);const out=exportFactorPreviews(calculateFactorPreviews(rows,{}));assert.ok(out.includes('"kgCO2"'));assert.ok(out.includes('"\'=1+1"'));assert.ok(out.includes('DEMO_ONLY'))})

const blend={...base,id:42,factor_code:'UK26_1_101_1011_8_1',factor_name:'Fuels / Liquid fuels / Diesel (average biofuel blend)',category:'diesel',scope:1,status:'APPROVED',activity_unit:'litre',factor_unit:'kgCO2e/litre',factor_value:'2.58354',source_name:'UK DESNZ 2026 v1.2',source_reference:'Source fixture | ID=1_101_1011_8_1; reference metadata',valid_from:'2026-01-01',valid_to:'2026-12-31'}
const blendKg={...blend,id:43,factor_code:'UK26_1_101_1011_15_1',activity_unit:'kg',factor_unit:'kgCO2e/kg',factor_value:'3.10416462',source_reference:'Source fixture | ID=1_101_1011_15_1; reference metadata'}
test('explicit published blend references calculate only as demo with separate-reporting warning',()=>{
 const input=prepareFactorCsv('factor_code,version,quantity,unit,date\nUK26_1_101_1011_8_1,1,20,litre,2026-12-30\nUK26_1_101_1011_15_1,1,5,kg,2026-12-30')
 const results=calculateFactorPreviews(findFactorCandidates(input,[blend,blendKg]),{})
 assert.deepEqual(results.map(r=>r.result.result),['51.6708','15.5208231'])
 for(const {result} of results){assert.equal(result.official,false);assert.equal(result.persisted,false);assert.ok(result.warnings.some(w=>w.includes('Biogenic CO2 is not separately calculated')))}
})
test('blend references are excluded without exact version and source identity',()=>{
 const input=prepareFactorCsv('factor_code,version,quantity,unit,date\nUK26_1_101_1011_8_1,1,20,litre,2026-12-30')[0]
 for(const [i,f] of [[{...input,factor_code:'',factor_version:'',description:'diesel'},blend],[{...input,factor_version:''},blend],[input,{...blend,source_reference:'wrong source'}],[input,{...blend,source_name:'Other source'}],[input,{...blend,status:'INACTIVE'}],[{...input,reporting_date:'2027-01-01'},blend]]){
  const rows=findFactorCandidates([i],[f])
  assert.equal(rows[0].count,0)
  assert.ok(calculateFactorPreviews(rows,{})[0].error)
 }
})
test('unresolved factor reports actionable distinct messages',()=>{
 const [input]=prepareFactorCsv('factor_code,version,quantity,unit,date\nA,1,5,kg,2026-12-30')
 for(const [factors,pattern] of [[[],/not found/],[[{...base,activity_unit:'litre'}],/exact unit/],[[{...base,factor_name:'Charcoal',category:'fuel',scope:1}],/separate reporting/]]){
  assert.match(calculateFactorPreviews(findFactorCandidates([input],factors),{})[0].error,pattern)
 }
})
