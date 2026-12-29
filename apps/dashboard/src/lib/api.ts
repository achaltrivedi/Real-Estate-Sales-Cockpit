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

/** A sleeping free-tier host holds requests for a minute or more: give up on reads early and say so instead. */
const READ_TIMEOUT_MS = 8_000;

const staffFetch: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    // Reads only: a timed-out write may still have been applied.
    ...(!init?.method || init.method === 'GET'
      ? { signal: AbortSignal.timeout(READ_TIMEOUT_MS) }
      : {}),
    headers: { ...(init?.headers as Record<string, string> | undefined), ...staffHeaders() },
    cache: 'no-store',
  });

export const api = createApiClient(API_URL, staffFetch);

/** Nudges a sleeping API awake. Never throws; the reply doesn't matter, only that the request arrives. */
export async function wakeApi(): Promise<void> {
  await fetch(`${API_URL}/health`, {
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    cache: 'no-store',
  }).catch(() => undefined);
}

export type ApiFailure = 'waking' | 'token' | 'error';

/** Why a page couldn't load: the host is asleep or unreachable, it refuses our token, or something else broke. */
export function apiFailure(err: unknown): ApiFailure {
  if (err instanceof ApiClientError) {
    if (err.status === 401 || err.status === 403) return 'token';
    return [502, 503, 504].includes(err.status) ? 'waking' : 'error';
  }
  const name = err instanceof Error ? err.name : '';
  // fetch rejects with TypeError when it can't connect, and TimeoutError from the signal above.
  return name === 'TypeError' || name === 'TimeoutError' ? 'waking' : 'error';
}

/** Readable message from an API error, for inline form feedback. */
export function apiErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    const p = err.payload as { error?: string } | null;
    return p?.error ?? `API ${err.status}`;
  }
  return 'The API is not reachable';
}
export { ApiClientError };
