import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCsv, prepareCsv, classifyCsvRows, exportResults, CSV_TEMPLATE} from '../src/lib/csvClassifier.mjs'

test('BOM, CRLF, escaped quotes, commas and newline in quoted field', () => {
  assert.deepEqual(parseCsv('\uFEFFdescription,unit\r\n"Rice, ""white""\nraw",kg\r\n'), [['description','unit'],['Rice, "white"\nraw','kg']])
})
test('template and aliases preserve quantity and optional date', () => {
  assert.equal(prepareCsv(CSV_TEMPLATE).length, 4)
  assert.deepEqual(prepareCsv('Item,Quantity,Unit,Date\nKottu,4,kg,2026-12-30')[0], {line_id:'csv-1',description:'Kottu',activity_value:'4',activity_unit:'kg',reporting_date:'2026-12-30'})
})
test('invalid CSV and invalid data are rejected', () => {
  for (const text of ['description,unit\n"bad,kg','description,unit\na"bc,kg','description\nBanana','description,unit\nBanana,kg,extra','description,unit,date\nBanana,kg,2026-02-30','description,unit,quantity\nBanana,kg,-2','description,item,unit\nApple,Apple,kg','description,unit\n,kg','description,unit\nApple,']) assert.throws(()=>prepareCsv(text))
})
test('row and byte limits', () => {
  assert.throws(()=>prepareCsv('description,unit\n'+'Apple,kg\n'.repeat(501)), /500/)
  assert.throws(()=>prepareCsv('x'.repeat(2*1024*1024+1)), /2 MB/)
})
test('51 rows sent as 25,25,1 and joined by line_id; quantity never sent', async () => {
  const rows = prepareCsv('description,unit,quantity\n'+'Apple,kg,3\n'.repeat(51))
  const chunks=[], results=[]
  await classifyCsvRows(rows,async (path, opts)=> {
    assert.equal(path,'/classifier/predict-batch')
    const items=opts.body.items
    assert.ok(items.every(r=>!('activity_value' in r)))
    chunks.push(items.length)
    return {items:[...items].reverse().map(r=>({line_id:r.line_id,category:'food'}))}
  }, c=>results.push(...c))
  assert.deepEqual(chunks,[25,25,1])
  assert.equal(results.length,51)
  assert.ok(results.every(r=>r.input.line_id===r.prediction.line_id))
})
test('mismatched API IDs rejected; previous completed chunk retained', async () => {
  const rows=prepareCsv('description,unit\n'+'Apple,kg\n'.repeat(26))
  const done=[]
  await assert.rejects(classifyCsvRows(rows,async (_,o)=>({items:o.body.items.length===25?o.body.items:[{line_id:'wrong'}]}), c=>done.push(...c)),/row IDs/)
  assert.equal(done.length,25)
})
test('export neutralizes spreadsheet formulas and suppresses abstained confidence', () => {
  const out=exportResults([{input:{line_id:'csv-1',description:'=1+1',activity_unit:'kg'},prediction:{category:null,confidence:.99,reason:'unknown',model_version:'v1',factor_candidates:[]}}])
  assert.ok(out.includes('"\'=1+1"'))
  assert.ok(!out.includes('99.0'))
  assert.ok(out.includes('"Manual review required"'))
})
