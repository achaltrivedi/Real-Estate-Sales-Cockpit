import { defineConfig, devices } from '@playwright/test';
import { DASHBOARD_PASSWORD, PORTS, STAFF_API_TOKEN, URLS, WHATSAPP_VERIFY_TOKEN } from './env';

// Runs the whole demo stack on mock adapters (memory store, mock WhatsApp, rule-based qualifier):
// offline, free and deterministic. `E2E_SKIP_BUILD=1` reuses the last e2e build for quick reruns.
const build = (pkg: string) =>
  process.env.E2E_SKIP_BUILD
    ? ''
    : `pnpm turbo run build --filter=${pkg} --output-logs=errors-only && `;

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Locally, use the installed Chrome (no browser download); CI installs Playwright's Chromium.
    channel: process.env.PW_CHANNEL ?? (process.env.CI ? undefined : 'chrome'),
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      cwd: '..',
      command: 'pnpm --filter @gsc/api start',
      url: `${URLS.api}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        API_PORT: String(PORTS.api),
        DATA_DRIVER: 'memory',
        LLM_PROVIDER: 'mock',
        MESSAGING_CHANNEL: 'mock',
        CRM_ADAPTER: 'mock',
        STAFF_API_TOKEN,
        WHATSAPP_VERIFY_TOKEN,
        CORS_ORIGINS: URLS.web,
        LOG_LEVEL: 'warn',
      },
    },
    {
      cwd: '..',
      // NEXT_PUBLIC_* is baked in at build time, so the website is built against the e2e API port.
      command: `${build('@gsc/web')}pnpm --filter @gsc/web exec next start -p ${PORTS.web}`,
      url: `${URLS.web}/en`,
      reuseExistingServer: false,
      // Show the build's output (Playwright drops server stdout by default), so a failed build says why.
      stdout: 'pipe',
      timeout: 600_000,
      env: { NEXT_PUBLIC_API_URL: URLS.api, NEXT_PUBLIC_DEFAULT_PROJECT_ID: 'prj_azure_crest' },
    },
    {
      cwd: '..',
      command: `${build('@gsc/dashboard')}pnpm --filter @gsc/dashboard exec next start -p ${PORTS.dashboard}`,
      url: `${URLS.dashboard}/login`,
      reuseExistingServer: false,
      stdout: 'pipe',
      timeout: 600_000,
      env: { API_URL: URLS.api, STAFF_API_TOKEN, DASHBOARD_PASSWORD },
    },
  ],
});
