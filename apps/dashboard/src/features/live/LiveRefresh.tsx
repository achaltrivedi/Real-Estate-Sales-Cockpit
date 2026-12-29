'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * Keeps every page fresh: listens to the engine's change feed (proxied by /api/stream so the staff
 * token stays server-side) and re-renders the current page, debounced.
 *
 * Hosting-aware: serverless hosts cut long responses (the proxy caps itself at 60s), so the stream
 * drops and EventSource reconnects by itself; every reconnect refreshes once to pick up anything that
 * changed in the gap. While the stream is down it polls every 20s. A hidden tab closes the stream
 * (no function time burned on a forgotten tab) and catches up when it becomes visible again.
 */
export function LiveRefresh({ live, reconnecting }: { live: string; reconnecting: string }) {
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let es: EventSource | undefined;
    let opened = false;
    const refresh = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 400);
    };
    const connect = () => {
      if (es) return;
      es = new EventSource('/api/stream');
      es.onopen = () => {
        setConnected(true);
        if (opened) refresh(); // a reconnect: events may have been missed while it was down
        opened = true;
      };
      es.onmessage = refresh;
      es.onerror = () => setConnected(false);
    };
    const disconnect = () => {
      es?.close();
      es = undefined;
      setConnected(false);
    };
    const onVisibility = () => (document.hidden ? disconnect() : connect());

    if (!document.hidden) connect();
    document.addEventListener('visibilitychange', onVisibility);
    const poll = setInterval(() => {
      if (document.hidden || es?.readyState === EventSource.OPEN) return;
      // An HTTP error (API asleep → 502) closes an EventSource for good, so open a new one.
      if (es?.readyState === EventSource.CLOSED) {
        es = undefined;
        connect();
      }
      router.refresh();
    }, 20_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      disconnect();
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
