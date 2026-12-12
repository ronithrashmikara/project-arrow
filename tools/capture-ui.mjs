import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../frontend/node_modules/playwright/index.mjs';

const output = fileURLToPath(new URL('../screenshots/local/', import.meta.url));
await mkdir(output, { recursive: true });

const pages = [
  ['workspace', 'http://127.0.0.1:5173/'],
  ['policy-research', 'http://127.0.0.1:5174/policy'],
  ['owner-gm', 'http://127.0.0.1:5180/'],
  ['verifier', 'http://127.0.0.1:5176/'],
  ['hotel-reporting', 'http://127.0.0.1:5175/'],
];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const failures = [];

for (const [name, url] of pages) {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (name === 'policy-research') {
    await page.waitForFunction(() => !document.body.innerText.includes('Loading national figures'), { timeout: 20000 });
  } else {
    await page.waitForTimeout(1300);
  }
  const body = await page.locator('body').innerText();
  if (!response?.ok()) failures.push(`${name}: HTTP ${response?.status() ?? 'no response'}`);
  if (body.trim().length < 80) failures.push(`${name}: mostly empty page (${body.trim().length} characters)`);
  await page.screenshot({ path: join(output, `${name}.png`), fullPage: true });
  console.log(`${name}: HTTP ${response?.status() ?? 'no response'}, ${body.trim().length} visible text characters`);

  if (name === 'owner-gm') {
    await page.locator('nav a[href="#scenario"]').click();
    await page.locator('#electricity_reduction_pct').fill('15');
    await page.locator('#fuel_reduction_pct').fill('10');
    await page.locator('#scope3_reduction_pct').fill('5');
    await page.locator('#investment_lkr').fill('1000000');
    await page.locator('#annual_savings_lkr').fill('200000');
    await page.locator('#scenario-form button').click();
    const result = page.locator('[data-testid="scenario-result"]');
    await result.waitFor({ state: 'visible', timeout: 15000 });
    await page.screenshot({ path: join(output, 'owner-savings-scenario.png'), fullPage: true });
    console.log('owner-savings-scenario: POST /owner/scenario rendered results');
  }
}

await browser.close();
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Screenshots saved in ${output}`);
}
