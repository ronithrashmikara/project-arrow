import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareCalculationCsv,calculationTemplate,approvedCatalogue,calculateCsvRows,exportCalculations} from '../src/lib/csvEmissionCalculator.mjs'
const f={status:'APPROVED',factor_code:'TEST',version:1,activity_unit:'MJ',factor_name:'Test only',factor_value:0.2,factor_unit:'kgCO2e/MJ'}
const draft={...f,status:'DRAFT',factor_code:'DRAFT1'}
test('valid quantity, version, date and aliases',()=> {
 const rows=prepareCalculationCsv('item,quantity,unit,factor_code,version,date\nDiesel,100,MJ,TEST,1,2026-12-30')
 assert.equal(rows[0].activity_value,'100');assert.equal(rows[0].factor_version,'1')
})
test('invalid data and max rows',()=>{
 for(const value of ['-1','NaN','Infinity','', '1,000'])assert.throws(()=>prepareCalculationCsv('activity_value,unit,factor_code\n'+value+',MJ,TEST'))
 assert.throws(()=>prepareCalculationCsv('quantity,unit,factor_code,date\n10,MJ,TEST,2026-02-30'))
 assert.throws(()=>prepareCalculationCsv('quantity,unit,factor_code\n'+'1,MJ,TEST\n'.repeat(101)))
})
test('only approved template and catalogue',()=>{
 assert.equal(prepareCalculationCsv(calculationTemplate([f,draft])).length,1)
 assert.ok(!approvedCatalogue([f,draft]).includes('DRAFT1'))
})
test('approved only, server calculation, per-row trace',async()=>{
 const rows=prepareCalculationCsv('quantity,unit,factor_code,version\n100,MJ,TEST,1\n10,MJ,DRAFT1,1\n2,kg,TEST,1')
 const done=[]
 await calculateCsvRows(rows,[f,draft],async(path,{body})=>{
  assert.equal(path,'/ghg/calculate');assert.equal(body.factor_code,'TEST')
  if(body.activity_unit==='kg')throw new Error('Incompatible unit')
  return {factor_code:'TEST',factor_version:1,emissions_kg_co2e:'20',source_name:'Test fixture'}
 },r=>done.push(r))
 assert.equal(done.length,3);assert.equal(done[0].result.emissions_kg_co2e,'20');assert.ok(done[1].error);assert.ok(done[2].error)
})
test('export guards spreadsheet cells',()=>{
 const text=exportCalculations([{input:{id:'csv-1',description:'=1+1',factor_code:'TEST'},error:'invalid'}])
 assert.ok(text.includes('"\'=1+1"'));assert.ok(text.includes('"ERROR"'))
})
test('authentication stop preserves completed rows',async()=>{
 const rows=prepareCalculationCsv('quantity,unit,factor_code\n1,MJ,TEST\n2,MJ,TEST\n3,MJ,TEST')
 const done=[]
 await assert.rejects(calculateCsvRows(rows,[f],async(_,o)=>{if(o.body.activity_value==='2')throw new Error('Unauthorized');return {factor_code:'TEST',factor_version:1,emissions_kg_co2e:'1'}},r=>done.push(r)),/Batch stopped/)
 assert.equal(done.length,2)
})
