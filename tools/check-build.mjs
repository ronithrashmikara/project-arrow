import { chromium } from '../frontend/node_modules/playwright/index.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } })
const dir = 'screenshots/local/'
const url = (port) => 'http://127.0.0.1:' + port
page.setDefaultTimeout(15000)
const bad = []
page.on('pageerror', (e) => bad.push(e.message))
page.on('response', (r) => {
  if (r.status() >= 400) bad.push(r.status() + ' ' + r.url())
})
const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(350)
  await page.screenshot({
    path: dir + name + '.png',
    fullPage: true,
    style: 'aside{position:static!important;height:auto!important}',
  })
  console.log(name)
}
try {
  await page.goto(url(5173))
  await page.locator('.readings').filter({ hasText: 'guest nights' }).waitFor()
  await page.locator('.enter').click()
  await page.locator('.metric').first().waitFor()
  for (const section of ['forecast', 'governance', 'reports', 'audit']) {
    await page.locator('nav a[href="#' + section + '"]').click()
    if (section === 'forecast') await page.locator('#retrain').waitFor()
    if (section === 'reports') {
      await page.locator('#receipt-form button').click()
      await page.waitForFunction(
        () => document.querySelector('.result img')?.naturalWidth > 0,
      )
    }
    await shot(
      section === 'reports'
        ? 'receipts'
        : section === 'forecast'
          ? 'models'
          : section,
    )
  }
  for (const w of [390, 1440]) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 1000 })
    for (const section of [
      'overview',
      'forecast',
      'scenario',
      'governance',
      'reports',
      'audit',
    ]) {
      await page.locator('nav a[href="#' + section + '"]').click()
      await page.waitForTimeout(200)
      console.log(w, section)
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 2,
        )
      )
        bad.push('overflow ' + w + ' ' + section)
      if (w === 390 && section === 'overview') await shot('mobile-owner')
    }
  }
  if (process.argv.includes('--admin')) {
    await page.goto(url(5181) + '/hotels')
    await page.getByText('Arrow Demo Hotel', { exact: true }).first().waitFor()
    await shot('administration')
    for (const path of [
      '',
      'factors',
      'peer-groups',
      'users',
      'reminders',
      'audit',
      'classifier',
    ]) {
      await page.goto(url(5181) + '/' + path)
      await page.locator('h1').first().waitFor()
      await page.waitForTimeout(500)
      console.log(path, await page.locator('h1').first().innerText())
    }
  }
  assert.deepEqual(bad, [])
} finally {
  await browser.close()
}
