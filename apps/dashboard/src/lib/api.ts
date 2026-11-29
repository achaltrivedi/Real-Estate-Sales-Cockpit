import { ApiClientError, createApiClient } from '@gsc/contracts/client';

/**
 * Server-side only: the staff token never reaches the browser. Pages (server components), server
 * actions and the /api/stream proxy call the engine through this; client components never do.
 */
export const API_URL = (
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:4000'
).replace(/\/$/, '');

export function staffHeaders(): Record<string, string> {
  const token = process.env.STAFF_API_TOKEN;
  return token ? { authorization: `Bearer ${token}` } : {};
}

const staffFetch: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    headers: { ...(init?.headers as Record<string, string> | undefined), ...staffHeaders() },
    cache: 'no-store',
  });

export const api = createApiClient(API_URL, staffFetch);

/** Readable message from an API error, for inline form feedback. */
export function apiErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    const p = err.payload as { error?: string } | null;
    return p?.error ?? `API ${err.status}`;
  }
  return 'The API is not reachable';
}
export { ApiClientError };
