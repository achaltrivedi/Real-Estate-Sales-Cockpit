import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import type { NextConfig } from 'next';

// Local dev: share the repo-root .env with the API. Only the dashboard's own keys are taken
// (never NODE_ENV, which would break `next build`), and variables already set always win.
const SHARED = [
  'API_URL',
  'NEXT_PUBLIC_API_URL',
  'STAFF_API_TOKEN',
  'DASHBOARD_PASSWORD',
  'DEFAULT_PROJECT_ID',
];
try {
  // next runs with cwd = apps/dashboard
  const root = parseEnv(readFileSync(resolve(process.cwd(), '../../.env'), 'utf8')) as Record<
    string,
    string
  >;
  for (const k of SHARED) if (process.env[k] === undefined && root[k]) process.env[k] = root[k];
} catch {
  /* no root .env: fine (CI, hosting) */
}

const config: NextConfig = {
  transpilePackages: ['@gsc/contracts', '@gsc/ui'],
};
export default config;
