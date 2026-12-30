
import {parseCsv} from './csvClassifier.mjs'

const key = (code,version) =>
  JSON.stringify([String(code),Number(version)])

export function parseApprovalCsv(text) {
  if(new TextEncoder().encode(text).length > 2097152)
    throw Error('CSV exceeds 2 MB')

  const rows = parseCsv(text)

  if(rows.length < 2 || rows.length > 5001)
    throw Error('CSV must contain 1 to 5000 factor rows')

  const header = rows[0].map(
    s=>s.trim().toLowerCase()
  )

  const c = header.indexOf('factor_code')
  const v = header.indexOf('version')

  if(c < 0 || v < 0 || header.length !== 2)
    throw Error('Use exactly factor_code,version columns')

  const keys = new Set()

  for(const [i,row] of rows.slice(1).entries()) {
    const code = (row[c]??'').trim()
    const version = (row[v]??'').trim()

    if(row.length !== 2 ||
       !code ||
       code.length > 150 ||
       !/^\d+$/.test(version) ||
       !Number.isSafeInteger(Number(version)) ||
       Number(version)<1)
      throw Error('Invalid factor code/version at row '+(i+2))

    const k = key(code,version)

    if(keys.has(k))
      throw Error('Duplicate factor at row '+(i+2))

    keys.add(k)
  }

  return keys
}

export function resolveApprovalCsv(keys,rows) {

  const index = new Map()

  for(const row of rows) {
    const k = key(row.factor_code,row.version)

    if(!keys.has(k))continue

    if(!index.has(k))index.set(k,[])

    index.get(k).push(row)
  }

  const ids = new Set()
  const issues = []
  let approved = 0

  for(const k of keys) {

    const found = index.get(k)||[]

    if(found.length!==1) {
      issues.push(k+': missing or ambiguous')
      continue
    }

    const r = found[0]

    if(r.status==='APPROVED') {
      approved++
      continue
    }

    if(r.status!=='DRAFT' ||
       !Number.isSafeInteger(Number(r.id)) ||
       Number(r.id)<=0) {
      issues.push(k+': not an eligible draft')
      continue
    }

    if(ids.has(Number(r.id))) {
      issues.push(k+': repeated database ID')
      continue
    }

    ids.add(Number(r.id))
  }

  return {ids,issues,approved}
}
