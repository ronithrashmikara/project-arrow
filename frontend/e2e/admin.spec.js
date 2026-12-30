import { test, expect } from '@playwright/test'

test('hotel registration, verification, reminders and audit', async ({ page }) => {
  const name = `E2E hotel ${Date.now()}`
  await page.goto('/hotels')
  await expect(page.getByLabel('Hotel name')).toHaveCount(0)
  await page.getByRole('link', { name: '+ Register hotel' }).click()
  await expect(page.getByRole('heading', { name: 'Register a hotel' })).toBeVisible()
  await page.getByLabel('Hotel name').fill(name)
  await page.getByLabel(/^Registration number/).fill('E2E-TEST')
  await page.getByRole('button', { name: 'Register hotel' }).click()
  const hotel = page.getByRole('row').filter({ hasText: name })
  await hotel.getByLabel(`Status for ${name}`).selectOption('APPROVED')
  await expect(page.getByRole('alert')).toContainText('Complete the manual registration verification')
  await hotel.getByRole('link', { name: 'View hotel' }).click()
  await page.getByRole('link', { name: 'Record SLTDA check' }).click()
  const form = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Record SLTDA registration check' }) })
  await form.getByLabel('Document or register reference').fill('Synthetic integration fixture')
  const expiry = new Date()
  expiry.setUTCDate(expiry.getUTCDate() + 10)
  const day = expiry.toISOString().slice(0, 10)
  await form.getByLabel('Registration expiry date').fill(day)
  await form.getByRole('button', { name: 'Save registration check' }).click()
  await expect(hotel.getByText('VERIFIED', { exact: true })).toBeVisible()
  await hotel.getByLabel(`Status for ${name}`).selectOption('APPROVED')
  await expect(hotel.locator('td .status').filter({ hasText: /^APPROVED$/ })).toBeVisible()

  await page.getByRole('link', { name: 'Reminders', exact: true }).click()
  const reminder = page.getByRole('row').filter({ hasText: name })
  await expect(reminder).toContainText('UPCOMING')
  await expect(reminder).toContainText(day)
  await page.getByLabel('Expiry window').selectOption('7')
  await expect(reminder).toHaveCount(0)
  await page.getByLabel('Expiry window').selectOption('30')
  await expect(reminder).toContainText('10 days')
  await page.getByLabel('Reminder status').selectOption('OVERDUE')
  await expect(reminder).toHaveCount(0)
  await page.getByLabel('Reminder status').selectOption('UPCOMING')
  await expect(reminder).toBeVisible()

  await page.getByRole('link', { name: 'Audit logs' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'HOTEL_APPROVED' }).first()).toBeVisible()
  await page.getByLabel('Event action').fill('HOTEL_APPROVED')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'HOTEL_REGISTERED' })).toHaveCount(0)
  await page.getByRole('button', { name: 'View event' }).first().click()
  await expect(page.getByRole('heading', { name: 'Event details' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download current page (JSON)' }).click()
  expect((await download).suggestedFilename()).toBe('arrow-audit-page.json')
})

test('reporting date uses the correct factor and stores the trace', async ({ page }) => {
  const code = `E2E_GRID_${Date.now()}`
  await page.goto('/factors')
  await expect(page.getByRole('heading', { name: 'Add a draft factor' })).toHaveCount(0)
  await page.getByRole('link', { name: '+ Add factor' }).click()
  const create = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Add a draft factor' }) })
  await create.getByLabel('Factor code').fill(code)
  await create.getByLabel('Factor name').fill('E2E grid test')
  await create.getByLabel('Category').fill('electricity')
  await create.getByLabel('Activity unit').fill('kWh')
  await create.getByLabel('Factor unit').fill('kgCO2e/kWh')
  await create.getByLabel('Factor value').fill('0.5')
  await create.getByLabel('Source name').fill('Synthetic E2E fixture')
  await create.getByLabel('Valid from (optional)').fill('2025-01-01')
  await create.getByLabel('Valid to (optional)').fill('2025-12-31')
  await create.getByRole('button', { name: 'Save draft' }).click()
  const factor = page.getByRole('row').filter({ hasText: code })
  await factor.getByRole('button', { name: `Approve ${code} version 1` }).click()
  await factor.getByRole('link', { name: 'New version' }).click()
  const next = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Create a new factor version' }) })
  await next.getByLabel('Factor value').fill('0.6')
  await next.getByLabel('Valid from (optional)').fill('2026-01-01')
  await next.getByLabel('Valid to (optional)').fill('2026-12-31')
  await next.getByRole('button', { name: 'Save new version as draft' }).click()
  await page.getByRole('button', { name: `Approve ${code} version 2` }).click()

  // Start with a fresh page after the factor approval/reload completes.
  await page.goto('/factors?view=calculate')
  await expect(page.getByRole('heading', { name: 'Emission calculator' })).toBeVisible()
  const calculation = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Test a calculation' }) })
  const amount = calculation.getByLabel('Activity value')
  await calculation.getByLabel('Activity unit').fill('MJ')
  await calculation.getByLabel('Approved factor').selectOption(code)

  for (const [date, expected, version] of [
    ['2025-12-31', '50', 1],
    ['2026-06-01', '60', 2],
  ]) {
    await calculation.getByLabel(/Reporting date/).fill(date)
    // Selecting a factor/date can trigger re-renders: fill required amount last.
    await calculation.getByLabel('Activity unit').fill('MJ')
    await amount.fill('360')
    await expect(amount).toHaveValue('360')
    await expect.poll(() => calculation.locator('form').evaluate(f => f.checkValidity())).toBe(true)
    const [response] = await Promise.all([
      page.waitForResponse(r =>
        r.url().includes('/ghg/calculate') && r.request().method() === 'POST'
      ),
      calculation.getByRole('button', { name: 'Calculate emissions' }).click(),
    ])
    expect(response.status(), `GHG request for ${date}`).toBe(200)
    const data = await response.json()
    expect(Number(data.emissions_kg_co2e)).toBe(Number(expected))
    expect(data.factor_version).toBe(version)
    await expect(calculation.locator('.calculation-result .result strong'))
      .toHaveText(`${expected} kg CO₂e`)
  }
  await page.reload()
  const history = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Calculation history' }) })
  await expect(history.getByRole('row').filter({ hasText: code })).toHaveCount(2)
})

test('prototype user management is gated and navigation is mobile-friendly', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/users')
  await expect(page.getByRole('heading', { name: 'Shared authentication required' })).toBeVisible()
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBe(390)
})

test('dashboard shows database health and API monitoring', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'API monitoring' })).toBeVisible()
  const health = page.locator('section').filter({ has: page.getByRole('heading', { name: 'System health' }) })
  await expect(health.getByText('Online', { exact: true })).toHaveCount(2)
  const monitoring = page.locator('section').filter({ has: page.getByRole('heading', { name: 'API monitoring' }) })
  await expect(monitoring.getByText('Requests since restart')).toBeVisible()
  await expect(monitoring.getByText('p95 response time (recent requests)')).toBeVisible()
  await page.getByRole('button', { name: 'Refresh status' }).click()
  await expect(monitoring.getByText('Server errors (5xx)')).toBeVisible()
})

test('reference catalog recognizes existing imports or imports a historical factor as draft', async ({ page }) => {
  // This catalog candidate has a fixed (factor_code, version) unique key.
  // Never attempt duplicate import against a database reused by earlier E2E runs.
  const code = 'SLSEA_GRID_AEF_CO2'
  const version = 5
  const response = await page.request.get('http://127.0.0.1:58137/factors')
  expect(response.ok()).toBeTruthy()
  const before = await response.json()
  const existing = before.find(f => f.factor_code === code && Number(f.version) === version)

  await page.goto('/factors')
  await page.getByRole('link', { name: 'Reference catalog' }).click()
  const catalog = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Source-backed reference catalog' }) })
  const row = catalog.getByRole('row').filter({ hasText: 'Sri Lanka grid 2023 (CO2 only)' })
  await expect(row).toContainText('0.4242')
  if (!existing) {
    await row.getByRole('button', { name: 'Import draft' }).click()
  }
  await expect(row.getByText('In library')).toBeVisible({ timeout: 15000 })

  await page.getByRole('link', { name: 'Back to factor library' }).click()
  const library = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Factor library' }) })
  const imported = library.getByRole('row').filter({ hasText: 'Sri Lanka grid 2023 (CO2 only)' })
  if (existing) {
    await expect(imported).toContainText(existing.status)
  } else {
    await expect(imported).toContainText('DRAFT')
  }
})

test('smart classifier predicts and only calculates after factor confirmation', async ({ page }) => {
  const code = `CLASSIFIER_E2E_${Date.now()}`
  const created = await page.request.post('http://127.0.0.1:58137/factors', { data: {
    factor_code: code, factor_name: 'Synthetic classifier factor', category: 'electricity',
    scope: 2, activity_unit: 'kWh', factor_unit: 'kgCO2e/kWh', factor_value: '0.5',
    source_name: 'Synthetic E2E fixture', valid_from: '2026-01-01', valid_to: '2026-12-31',
  } })
  expect(created.ok()).toBeTruthy()
  const factor = await created.json()
  expect((await page.request.patch(`http://127.0.0.1:58137/factors/${factor.id}/approve`)).ok()).toBeTruthy()
  await page.goto('/classifier')
  await page.getByLabel('Item description').fill('CEB electricity monthly bill')
  await page.getByLabel('Activity value').fill('360')
  await page.getByLabel('Activity unit').fill('MJ')
  await page.getByLabel(/Reporting date/).fill('2026-07-01')
  await page.getByRole('button', { name: 'Predict category' }).click()
  await expect(page.getByRole('heading', { name: 'AI prediction' })).toBeVisible()
  await expect(page.getByText('Human review required')).toBeVisible()
  const row = page.getByRole('row').filter({ hasText: code })
  await expect(row).toBeVisible()
  const select = row.getByRole('button', { name: 'Select factor' })
  if (await select.count()) await select.click()
  await expect(page.getByText('50 kg CO₂e', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Confirm factor and calculate' }).click()
  await expect(page.getByText(/50(\.0+)? kg CO₂e/)).toBeVisible()
  await page.getByLabel('Item description').fill('office stationery purchase')
  await page.getByRole('button', { name: 'Predict category' }).click()
  await expect(page.getByText('Manual review required', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm factor and calculate' })).toHaveCount(0)
})

test('focused form views navigate and work on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/factors')
  await expect(page.getByRole('link', { name: 'Calculate emissions' })).toBeVisible()
  await page.getByRole('link', { name: 'Calculate emissions' }).click()
  await expect(page.getByRole('heading', { name: 'Emission calculator' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Factor library' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Emission calculator' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('link', { name: 'Back to factor library' }).click()
  await expect(page.getByRole('heading', { name: 'Factor library' })).toBeVisible()
  await page.goto('/peer-groups')
  await page.getByRole('link', { name: '+ Create peer group' }).click()
  const name = `E2E peer ${Date.now()}`
  await page.getByLabel('Group name').fill(name)
  await page.getByRole('button', { name: 'Create group' }).click()
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible()
  await page.getByRole('link', { name: 'Test peer-group match' }).click()
  await expect(page.getByRole('heading', { name: 'Test a peer-group match' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to peer groups' }).click()
  await expect(page.getByRole('heading', { name: 'Peer-group rules' })).toBeVisible()
})
