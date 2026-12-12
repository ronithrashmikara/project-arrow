import { chromium } from '../frontend/node_modules/playwright/index.mjs'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = 'screenshots/local/'
await mkdir('runtime', { recursive: true })
const b = await chromium.launch({ channel: 'msedge' })
const size = { width: 1280, height: 800 }
const ctx = await b.newContext({
  viewport: size,
  recordVideo: { dir: 'runtime', size },
})
const p = await ctx.newPage()
p.on('pageerror', (e) => console.log(e.message))
p.on('response', (r) => {
  if (!r.ok() && r.status() !== 304) console.log(r.status(), r.url())
})
p.setDefaultTimeout(45000)
const wait = (ms) => p.waitForTimeout(ms)
const go = async (port) => {
  assert.ok((await p.goto('http://127.0.0.1:' + port)).ok())
  await wait(1100)
}
const click = (s) => p.locator(s).click()
const section = (id) => click('nav a[href="#' + id + '"]')
async function shot(name, label) {
  await wait(550)
  assert.equal(await p.locator('[role=alert]').count(), 0)
  await p.screenshot({ path: dir + name + '.png', fullPage: true })
  console.log(name)
  await p.evaluate((label) => {
    const tag = document.createElement('div')
    tag.textContent = 'ARROW   /   12.12.26      +      ' + label
    tag.style.cssText =
      'pointer-events:none;position:fixed;bottom:28px;left:32px;padding:18px 34px;background:linear-gradient(110deg,#171428,#483352);color:#ffdfc3;border-left:4px solid #ffac82;box-shadow:0 8px 32px #150c3033;z-index:99999;border-radius:8px;font:600 19px Segoe UI;letter-spacing:1px'
    document.body.append(tag)
    tag
      .animate(
        [
          { transform: 'translateX(-110%)', opacity: 0 },
          { transform: 'none', opacity: 1, offset: 0.18 },
          { opacity: 1, offset: 0.84 },
          { transform: 'translateY(15px)', opacity: 0 },
        ],
        1900,
      )
      .finished.then(() => tag.remove())
  }, label)
  await wait(2050)
}
try {
  await go(5173)
  await shot('workspace', 'Hotel carbon intelligence')
  await click('.enter')
  await p.locator('.metric').first().waitFor()
  await shot('owner-gm', '01   Inventory & private rank')
  await section('forecast')
  await p.locator('svg[aria-labelledby=forecast-title]').waitFor()
  await shot('forecast', '02   Twelve months ahead')
  await click('#retrain')
  await p.getByText('Model evaluation completed').waitFor()
  await p.locator('#retrain').scrollIntoViewIfNeeded()
  await shot('models', '03   LightGBM vs seasonal baseline')
  await section('scenario')
  await p.getByText('Whole property', { exact: true }).click()
  await click('.check input')
  await click('#scenario-form button')
  await p.locator('[data-testid=scenario-result]').waitFor()
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot('owner-savings-scenario', '04   Five-year payback')
  await section('governance')
  await p.fill('#annual-budget', '265000')
  await click('form:has(#annual-budget) button')
  await p.getByText(/API saved/).waitFor()
  await p.locator('input[type=range]').press('ArrowRight')
  const month = await p
    .locator('#signoff-month option')
    .evaluateAll((a) => a.find((x) => x.textContent.includes('draft'))?.value)
  if (month) {
    await p.selectOption('#signoff-month', month)
    await p.fill('#signer-name', 'Demo Manager')
    await click('#signoff-ack')
    await click('form:has(#signoff-ack) button')
    await p.getByText(/API recorded/).waitFor()
  }
  await shot('governance', '05   Targets & monthly sign-off')
  await section('reports')
  for (const id of ['report', 'pdf', 'csv']) {
    const [d] = await Promise.all([
      p.waitForEvent('download'),
      click('#download-' + id),
    ])
    assert.equal(await d.failure(), null)
  }
  await click('#receipt-form button')
  await p.waitForFunction(
    () => document.querySelector('.result img')?.naturalWidth > 0,
  )
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot('receipts', '06   Reports & guest QR')
  await section('audit')
  await p.locator('.records li').first().waitFor()
  await shot('audit', '07   Approval history')
  for (const [port, name, title] of [
    [5175, 'hotel-reporting', 'Hotel reporting'],
    [5176, 'verifier', 'Evidence review'],
    ['5174/policy', 'policy-research', 'Policy & research'],
  ]) {
    await go(port)
    await p.locator('#arrow-boot-splash').waitFor({ state: 'hidden' })
    await shot(name, title)
  }
  await go(5173)
  await wait(1500)
} finally {
  await ctx.close()
  await p.video().saveAs('runtime/new-tour.webm')
  await b.close()
}
