
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  parseApprovalCsv,
  resolveApprovalCsv
} from '../src/lib/csvFactorApproval.mjs'

const rows = [
  {id:1,factor_code:'A',version:1,status:'DRAFT'},
  {id:2,factor_code:'A',version:2,status:'APPROVED'},
  {id:3,factor_code:'B',version:1,status:'INACTIVE'}
]

test('Exact code and version',()=>{
  const keys=parseApprovalCsv('factor_code,version\nA,1')
  assert.deepEqual(
    [...resolveApprovalCsv(keys,rows).ids],[1]
  )
})

test('Approved records skipped',()=>{
  const keys=parseApprovalCsv('factor_code,version\nA,2')
  assert.equal(resolveApprovalCsv(keys,rows).approved,1)
})

test('Missing version blocked',()=>{
  assert.throws(()=>parseApprovalCsv(
    'factor_code,version\nA,'
  ))
})

test('Duplicate records blocked',()=>{
  assert.throws(()=>parseApprovalCsv(
    'factor_code,version\nA,1\nA,01'
  ))
})

test('Unknown and inactive records flagged',()=>{
  const keys=parseApprovalCsv(
    'factor_code,version\nX,1\nB,1'
  )
  assert.equal(resolveApprovalCsv(keys,rows).issues.length,2)
})

test('Ambiguous record blocked',()=>{
  const keys=parseApprovalCsv(
    'factor_code,version\nA,1'
  )
  const duplicate=[...rows,{...rows[0],id:4}]
  assert.equal(
    resolveApprovalCsv(keys,duplicate).ids.size,0
  )
})
