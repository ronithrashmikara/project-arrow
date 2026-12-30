import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareBiomassCsv,calculateBiomassRows,exportBiomass,BIOMASS_TEMPLATE} from '../src/lib/biomassCsv.mjs'
test('template has four valid rows',()=>{const r=calculateBiomassRows(prepareBiomassCsv(BIOMASS_TEMPLATE));assert.equal(r.length,4);assert.ok(r.every(x=>x.result))})
test('wood kg uses existing NCV and separate memo',()=>{const [r]=calculateBiomassRows(prepareBiomassCsv('fuel,quantity,unit,date\nwood,100,kg,2026-12-30'));assert.equal(r.result.energy_MJ,'1560');assert.equal(r.result.ncv,'15.6');assert.equal(r.result.biogenic_kgCO2,'174.72');assert.equal(r.result.scope1_kgCO2e,'14.33952');assert.equal(r.result.official,false)})
test('MJ does not apply NCV',()=>{const [r]=calculateBiomassRows(prepareBiomassCsv('fuel,quantity,unit\ncharcoal,100,MJ'));assert.equal(r.result.energy_MJ,'100');assert.equal(r.result.ncv,null)})
test('unknown fuel, wrong unit, invalid date and zero rejected per row',()=>{const r=calculateBiomassRows(prepareBiomassCsv('fuel,quantity,unit,date\nunknown,1,kg,2026-12-30\nwood,1,L,2026-12-30\nwood,1,kg,2026-02-30\nwood,0,kg,2026-12-30'));assert.ok(r.every(x=>x.error))})
test('limits and header checks',()=>{assert.throws(()=>prepareBiomassCsv('fuel,unit\nwood,kg'));assert.throws(()=>prepareBiomassCsv('fuel,quantity,unit\n'+'wood,1,kg\n'.repeat(101)))})
test('export separates fields and protects formulas',()=>{const r=calculateBiomassRows(prepareBiomassCsv('fuel,quantity,unit\n=1+1,1,kg\nwood,1,kg'));const csv=exportBiomass(r);assert.ok(csv.includes('scope1_kgCO2e'));assert.ok(csv.includes('biogenic_kgCO2_memo'));assert.ok(csv.includes('"\'=1+1"'))})
