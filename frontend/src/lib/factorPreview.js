// Read-only arithmetic for the admin development preview. Never sends a
// factor or result to the official calculation endpoint or stores it.
const scopes = { food:3, waste:3, water:3, laundry:3, electricity:2, fuel:1, diesel:1, petrol:1, kerosene:1, lpg:1 }
export const categories = Object.keys(scopes).sort()
const aliases = { 'outsourced laundry':'laundry','grid electricity':'electricity','solid waste':'waste','water supply':'water','food purchases':'food','gasoline':'petrol','cooking gas':'lpg','diesel fuel':'diesel' }
const local = {pol:'coconut',annasi:'pineapple',amba:'mango',kesel:'banana',wambatu:'eggplant',karawila:'bitter gourd',parippu:'lentil',thakkali:'tomato',kukulmas:'chicken','kukul mas':'chicken',bithara:'egg',isso:'shrimp',apples:'apple',pineapples:'pineapple',coconuts:'coconut',bananas:'banana','gotu kola':'gotukola'}
const raw = new Set(['coconut','apple','pineapple','banana','mango','papaya','carrot','tomato','eggplant'])
const processed = /\b(oil|milk|cream|drink|juice|cake|bar|cookie|chocolate|sauce|dessert|jam|puree|canned|curry|dried|dehydrated|frozen|syrup|water|prepacked|cooked|compote|roasted|baked|pie|soup|salad)\b/
export const normalize = value => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
export const categoryKey = value => aliases[normalize(value)] || normalize(value)
const contains = (text, phrase) => (' '+text+' ').includes(' '+phrase+' ')
function decimal(raw) {
  const s=String(raw).trim()
  const m=/^(?:\+)?(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s)
  if(!m || s.length>80) throw Error('Enter a finite, non-negative decimal (e.g. 10 or 0.5).')
  const exp=Number(m[3] || 0)
  if(!Number.isInteger(exp) || Math.abs(exp)>30) throw Error('Decimal exponent outside demo limits.')
  let n=BigInt(m[1]+(m[2]||'')), scale=(m[2]||'').length-exp
  if(scale<0){n*=10n**BigInt(-scale);scale=0}
  if(scale>30 || n>10n**BigInt(15+scale)) throw Error('Decimal outside demo limits (max 1e15, 30 fractional places).')
  return {n,scale}
}
function render({n,scale}){
  let s=n.toString().padStart(scale+1,'0')
  if(scale)s=s.slice(0,-scale)+'.'+s.slice(-scale)
  return scale?s.replace(/0+$/,'').replace(/\.$/,''):s
}
function mul(a,b){return {n:a.n*b.n,scale:a.scale+b.scale}}
const datesValid=(row,day)=>day && (!row.valid_from||day>=row.valid_from) && (!row.valid_to||day<=row.valid_to)
function validDay(day){
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day+'T00:00:00Z')) && new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day
}
const separateFuel = row => ['fuel','diesel','petrol','kerosene','lpg'].includes(categoryKey(row.category)) &&
  /\b(charcoal|firewood|fuelwood|biomass|wood|bagasse|rice husk|biodiesel|biogas|biofuel blend)\b/.test(normalize(row.factor_name))

// Only the two imported UK average-diesel-blend aggregate factors may be
// multiplied in an explicit development CSV reference. Never infer these
// from a description, calculate a biomass split, or use them officially.
const blendReferences = {
  UK26_1_101_1011_8_1: ['litre', '1_101_1011_8_1'],
  UK26_1_101_1011_15_1: ['kg', '1_101_1011_15_1']
}
export function explicitBlendReference(row,{explicitFactorCode='',explicitVersion=''}={}){
  if(!row || !Object.hasOwn(blendReferences,explicitFactorCode) || row.factor_code!==explicitFactorCode ||
    String(row.version)!=='1' || String(explicitVersion)!=='1') return false
  const [unit,sourceId]=blendReferences[explicitFactorCode]
  return categoryKey(row.category)==='diesel' && Number(row.scope)===1 &&
    normalize(row.factor_name)==='fuels liquid fuels diesel average biofuel blend' &&
    row.activity_unit===unit && row.factor_unit==='kgCO2e/'+unit &&
    row.source_name==='UK DESNZ 2026 v1.2' &&
    String(row.source_reference??'').includes('ID='+sourceId+';') &&
    row.valid_from==='2026-01-01' && row.valid_to==='2026-12-31'
}
export function requiresSeparateFuelReview(row,options={}){
  return separateFuel(row) && !explicitBlendReference(row,options)
}
export function shortlist(rows,{query='',category='',unit='',status='',day='',explicitFactorCode='',explicitVersion=''}) {
  const q=normalize(query), term=local[q]||q
  if(day&&!validDay(day))return []
  // Literal word or phrase matching; never promote candidates by category alone
  // when a description was supplied. Status is not an applicability score.
  const cat=categoryKey(category)
  return rows.filter(r=>{
    if(!['APPROVED','DRAFT'].includes(r.status)||status&&status!==r.status) return false
    const rc=categoryKey(r.category)
    const fuelTypes = ['fuel','diesel','petrol','kerosene','lpg']
if(cat && rc !== cat &&
   !(cat === 'fuel' && fuelTypes.includes(rc)) &&
   !(rc === 'fuel' && fuelTypes.includes(cat))) return false
    if(scopes[rc]!==Number(r.scope))return false
    const unitKey = value => {
    const u = String(value ?? '').trim();
    if (['l','liter','liters','litre','litres'].includes(u.toLowerCase())) {
        return 'litre';
    }
    return u;
}
if(unit && unitKey(r.activity_unit) !== unitKey(unit)) return false
    if(day&&!datesValid(r,day))return false
    const name=normalize(r.factor_name),code=normalize(r.factor_code)
    if(term&&!contains(name,term)&&!contains(code,term))return false
    if(cat&&rc==='fuel'&&cat!=='fuel'&&!contains(name,cat)&&!contains(code,cat))return false
    if(rc==='food'&&raw.has(term)&&processed.test(name))return false
    // Charcoal and mixed biomass must use separate memo calculator.
    if(requiresSeparateFuelReview(r,{explicitFactorCode,explicitVersion}))return false
    return true
  }).sort((a,b)=>{
    const score=r=>!term?0 : normalize(r.factor_name)===term?3:normalize(r.factor_name).startsWith(term+' ')?2:1
    return score(b)-score(a)||String(a.factor_name).localeCompare(String(b.factor_name))||Number(b.version)-Number(a.version)
  })
}
export function preview(row,quantity,unit,day,confirmed,options={}){
  if(!row||!['DRAFT','APPROVED'].includes(row.status))throw Error('Select a draft or approved factor.')
  if(!confirmed)throw Error('Confirm the source, scope, geography and boundary.')
  if(!validDay(day)||!datesValid(row,day))throw Error('Reporting date is invalid or outside factor validity.')
  if(unit!==row.activity_unit)throw Error('Unit must match selected factor exactly.')
  if(requiresSeparateFuelReview(row,options))throw Error('Biomass or blended fuels need separate gas reporting and review.')
  const parts=String(row.factor_unit).split('/')
  if(parts.length!==2||parts[1].trim()!==unit||!['kgco2e','tco2e','gco2e','kgco2','tco2','gco2'].includes(parts[0].replace(/₂/g,'2').replace(/\s/g,'').toLowerCase()))throw Error('Unsupported factor unit.')
  const result=render(mul(decimal(quantity),decimal(row.factor_value)))
  return {mode:'DEMO_ONLY',official:false,persisted:false,status:row.status,factor_code:row.factor_code,factor_name:row.factor_name,version:row.version,category:row.category,scope:row.scope,source_name:row.source_name,source_reference:row.source_reference,valid_from:row.valid_from,valid_to:row.valid_to,reporting_date:day,activity_value:quantity,activity_unit:unit,factor_value:String(row.factor_value),factor_unit:row.factor_unit,result,result_unit:parts[0].trim(),warnings:['Preview only, not an official inventory result.',...(explicitBlendReference(row,options)?['UK average biofuel blend: published aggregate factor multiplication only. Biogenic CO2 is not separately calculated; do not use as an official or Sri Lankan inventory result.']:[]),...(row.status==='DRAFT'?['Draft factor has not been approved.']:[]),...(!row.valid_from||!row.valid_to?['Missing validity bounds; date suitability not established.']:[]),...(!/e$/i.test(parts[0].trim())?['CO2 only, not total CO2e.']:[]),'Review fuel form, geography, source, activity scope and lifecycle boundary.']}
}
const fuels={charcoal:['Charcoal','0.005673','0.112'],wood:['Wood / firewood / eligible wood waste','0.009192','0.112'],other:['Other primary solid biomass','0.009192','0.1']}
export function biomassPreview({fuel,quantity,unit,ncv,ncvSource,day,confirmed}){
  if(!fuels[fuel]||!confirmed)throw Error('Select a fuel and confirm fully biogenic commercial stationary combustion.')
  if(!validDay(day))throw Error('Select a valid reporting date.')
  let energy=decimal(quantity)
  if(energy.n===0n)throw Error('Activity must be positive.')
  if(unit==='kg'){
    const d=decimal(ncv)
    if(d.n===0n||d.n>100n*10n**BigInt(d.scale)||!String(ncvSource).trim())throw Error('Enter a documented positive fuel-specific NCV (MJ/kg, max 100) and source.')
    energy=mul(energy,d)
  }else if(unit!=='MJ')throw Error('Use MJ or kg.')
  const [name,scope,memo]=fuels[fuel]
  return {mode:'DEMO_ONLY',status:'REVIEW_ONLY',official:false,persisted:false,fuel:name,reporting_date:day,activity_value:quantity,activity_unit:unit,ncv:unit==='kg'?ncv:null,ncv_source:unit==='kg'?ncvSource:null,energy_MJ:render(energy),scope1_kgCO2e:render(mul(energy,decimal(scope))),biogenic_kgCO2:render(mul(energy,decimal(memo))),scope1_factor_kgCO2e_per_MJ:scope,biogenic_factor_kgCO2_per_MJ:memo,source:'IPCC 2006 Vol 2 Ch 2 Table 2.4; AR6 WGIII Annex II Table 9; GHG Protocol Calculation Tools FAQ',warnings:['International default, not Sri Lanka measured or approved.','Commercial/institutional stationary combustion only, no lifecycle, land use or upstream calculation.','Biogenic CO2 memo must not be added to Scope 1.','Reporting-date applicability not established.']}
}


export function getBiomassNcv(fuel) {
    const values = {
        wood: '15.6',
        charcoal: '29.5',
        other: '11.6'
    };

    if (!Object.hasOwn(values, fuel)) return null;

    return {
        value: values[fuel],
        source: 'IPCC 2006 Guidelines, Volume 2, Chapter 1, Table 1.2',
        reference: 'https://www.ipcc-nggip.iges.or.jp/public/2006gl/pdf/2_Volume2/V2_1_Ch1_Introduction.pdf'
    };
}