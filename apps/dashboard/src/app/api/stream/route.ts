import { LIVE_STREAM_PATH } from '@gsc/contracts';
import { API_URL, staffHeaders } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Proxies the engine's SSE feed: the browser can't send the staff token (EventSource has no headers). */
export async function GET(req: Request) {
  let upstream: Response;
  try {
    upstream = await fetch(`${API_URL}${LIVE_STREAM_PATH}`, {
      headers: staffHeaders(),
      signal: req.signal,
      cache: 'no-store',
    });
  } catch {
    return new Response('Engine unreachable', { status: 502 });
  }
  if (!upstream.ok || !upstream.body)
    return new Response('Engine refused the stream', { status: 502 });
  return new Response(upstream.body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
