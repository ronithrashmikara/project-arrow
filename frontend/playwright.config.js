import process from 'node:process'
import { defineConfig } from '@playwright/test'

if (process.env.ARROW_TEST_DATABASE !== '1' || !process.env.DB_NAME?.startsWith('arrow_test_')) {
  throw new Error('Use a separate arrow_test_* PostgreSQL database and set ARROW_TEST_DATABASE=1.')
}

const api = 'http://127.0.0.1:58000'
const ui = 'http://127.0.0.1:55173'
const python = process.env.ARROW_TEST_PYTHON ? `"${process.env.ARROW_TEST_PYTHON}"` : 'python'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: ui,
    headless: true,
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    },
  },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port 58000`,
      cwd: '../backend',
      url: `${api}/health`,
      reuseExistingServer: false,
      env: { ARROW_AUTH_MODE: 'prototype', ARROW_ALLOWED_ORIGINS: ui },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 55173 --strictPort',
      url: ui,
      reuseExistingServer: false,
      env: { VITE_API_URL: api, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
  ],
})
