/**
 * The e2e stack runs on its own ports so it never collides with (or silently reuses) a dev server
 * on 3000/3001/4000. All values are throwaway test values for the local mock stack, not secrets.
 */
export const PORTS = { api: 4300, web: 3300, dashboard: 3301 } as const;
export const URLS = {
  api: `http://localhost:${PORTS.api}`,
  web: `http://localhost:${PORTS.web}`,
  dashboard: `http://localhost:${PORTS.dashboard}`,
} as const;
export const STAFF_API_TOKEN = 'e2e-local-staff-token-not-a-secret';
export const DASHBOARD_PASSWORD = 'e2e-local-team-password';
export const WHATSAPP_VERIFY_TOKEN = 'e2e-local-verify-token';
