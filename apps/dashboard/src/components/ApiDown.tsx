import { apiFailure } from '@/lib/api';
import type { Dict } from '@/lib/i18n';

/** Shown in place of a page that couldn't load. LiveRefresh (in the layout) retries it every 20s. */
export function ApiDown({ error, t }: { error: unknown; t: Dict }) {
  const reason = apiFailure(error);
  console.error(`dashboard: API call failed (${reason})`, error);
  const message =
    reason === 'waking'
      ? process.env.VERCEL
        ? t.apiWaking
        : t.apiDown
      : reason === 'token'
        ? t.apiToken
        : t.apiError;
  return (
    <main className="mx-auto max-w-7xl px-4 py-10 text-ink-soft" role="status">
      {message}
    </main>
  );
}
