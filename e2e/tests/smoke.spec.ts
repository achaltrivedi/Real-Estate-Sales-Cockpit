import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { DASHBOARD_PASSWORD, STAFF_API_TOKEN, URLS, WHATSAPP_VERIFY_TOKEN } from '../env';

/** Keeps the post-deploy smoke test honest: every check must pass against the local stack. */
test('scripts/smoke.mjs passes against the e2e stack', async () => {
  const script = fileURLToPath(new URL('../../scripts/smoke.mjs', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [script], {
    env: {
      ...process.env,
      API_URL: URLS.api,
      WEB_URL: URLS.web,
      DASHBOARD_URL: URLS.dashboard,
      STAFF_API_TOKEN,
      WHATSAPP_VERIFY_TOKEN,
      DASHBOARD_PASSWORD,
    },
    timeout: 60_000,
  });
  expect(stdout).toContain('All checks passed');
  expect(stdout).not.toContain('skipped');
});
