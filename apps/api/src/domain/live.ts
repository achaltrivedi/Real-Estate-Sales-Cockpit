import { EventEmitter } from 'node:events';
import type { LiveEvent } from '@gsc/contracts';
import type { Store } from '../store/store';

/**
 * In-process change feed for the dashboard (`GET /events/stream`). One API instance is enough for
 * the demo; several instances would need Postgres LISTEN/NOTIFY behind the same interface.
 */
export class LiveFeed {
  private ee = new EventEmitter();
  constructor(private now: () => Date = () => new Date()) {
    this.ee.setMaxListeners(0); // one listener per open dashboard tab
  }
  publish(type: LiveEvent['type'], id: string) {
    this.ee.emit('change', { type, id, at: this.now().toISOString() } satisfies LiveEvent);
  }
  subscribe(fn: (e: LiveEvent) => void): () => void {
    this.ee.on('change', fn);
    return () => this.ee.off('change', fn);
  }
  get listenerCount() {
    return this.ee.listenerCount('change');
  }
}

type Emit = (feed: LiveFeed, result: unknown, args: unknown[]) => void;

/** Which writes announce what. Covers every code path (widget, WhatsApp, scheduler, dashboard). */
const EMITS: Partial<Record<keyof Store, Emit>> = {
  insertLead: (f, _r, [lead]) => f.publish('lead.created', (lead as { id: string }).id),
  updateLead: (f, r) => {
    if (r) f.publish('lead.updated', (r as { id: string }).id);
  },
  appendMessages: (f, _r, [conversationId, msgs]) => {
    if ((msgs as unknown[]).length) f.publish('message.created', conversationId as string);
  },
  setConversationStatus: (f, _r, [conversationId]) =>
    f.publish('conversation.updated', conversationId as string),
  insertViewing: (f, _r, [v]) => f.publish('viewing.changed', (v as { id: string }).id),
  updateViewing: (f, r) => {
    if (r) f.publish('viewing.changed', (r as { id: string }).id);
  },
  insertNote: (f, _r, [n]) => f.publish('note.created', (n as { id: string }).id),
};

/** Wraps a store so successful writes are published on the feed. Reads pass straight through. */
export function observeStore(inner: Store, feed: LiveFeed): Store {
  return new Proxy(inner, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== 'function') return value;
      const fn = value.bind(target) as (...a: unknown[]) => Promise<unknown>;
      const emit = EMITS[key as keyof Store];
      if (!emit) return fn;
      return async (...args: unknown[]) => {
        const result = await fn(...args);
        emit(feed, result, args);
        return result;
      };
    },
  });
}
