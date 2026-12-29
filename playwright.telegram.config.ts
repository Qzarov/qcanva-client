import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5270';

export default defineConfig({
  testDir: './tests',
  testMatch: 'dashboard-telegram.e2e.ts',
  workers: 1,
  reporter: 'line',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL, serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        '--js-flags=--max-old-space-size=1024',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
      ],
    },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5270 --strictPort',
    url: baseURL,
    reuseExistingServer: process.env.TELEGRAM_E2E_REUSE === '1',
    env: {
      VITE_API_URL: 'http://localhost:3001/api',
      VITE_QSPACE_TELEGRAM_CLOUD_ENABLED: '1',
      VITE_QSPACE_TELEGRAM_API_ID: '42',
      VITE_QSPACE_TELEGRAM_API_HASH: '0'.repeat(32),
    },
  },
});
