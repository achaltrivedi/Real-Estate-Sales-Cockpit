import { LIVE_STREAM_PATH } from '@gsc/contracts';
import { API_URL, staffHeaders } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
/** Serverless hosts cap a response's lifetime (60s fits every Vercel plan). */
export const maxDuration = 60;
/** End the stream cleanly just before the cap; EventSource reconnects after the engine's `retry: 5000`. */
const LIFETIME_MS = 55_000;

/** Proxies the engine's SSE feed: the browser can't send the staff token (EventSource has no headers). */
export async function GET(req: Request) {
  const upstreamAbort = new AbortController();
  req.signal.addEventListener('abort', () => upstreamAbort.abort());
  let upstream: Response;
  try {
    upstream = await fetch(`${API_URL}${LIVE_STREAM_PATH}`, {
      headers: staffHeaders(),
      signal: upstreamAbort.signal,
      cache: 'no-store',
    });
  } catch {
    return new Response('Engine unreachable', { status: 502 });
  }
  if (!upstream.ok || !upstream.body)
    return new Response('Engine refused the stream', { status: 502 });

  const reader = upstream.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const close = () => {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      const end = setTimeout(() => {
        upstreamAbort.abort();
        close();
      }, LIFETIME_MS);
      void (async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            controller.enqueue(value);
          }
        } catch {
          /* upstream aborted or dropped: the browser reconnects */
        } finally {
          clearTimeout(end);
          close();
        }
      })();
    },
    cancel() {
      upstreamAbort.abort();
    },
  });

  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
