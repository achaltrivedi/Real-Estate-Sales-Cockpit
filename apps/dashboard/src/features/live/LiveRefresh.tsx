'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * Keeps every page fresh: listens to the engine's change feed (proxied by /api/stream so the staff
 * token stays server-side) and re-renders the current page, debounced. While the stream is down it
 * falls back to polling every 20s; EventSource reconnects by itself.
 */
export function LiveRefresh({ live, reconnecting }: { live: string; reconnecting: string }) {
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const es = new EventSource('/api/stream');
    const refresh = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 400);
    };
    es.onopen = () => setConnected(true);
    es.onmessage = refresh;
    es.onerror = () => setConnected(false);
    const poll = setInterval(() => {
      if (es.readyState !== EventSource.OPEN) router.refresh();
    }, 20_000);
    return () => {
      es.close();
      clearInterval(poll);
      clearTimeout(timer.current);
    };
  }, [router]);

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted" role="status">
      <span
        className={`h-2 w-2 rounded-full ${connected ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'}`}
        aria-hidden
      />
      {connected ? live : reconnecting}
    </span>
  );
}
