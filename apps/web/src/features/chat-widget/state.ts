import type { Conversation, ConversationStatus, Lead, Message, Qualification, SendMessageResponse, Viewing } from '@gsc/contracts';

export interface UnitContext {
  unitId: string;
  unitCode: string;
}

export interface ChatState {
  open: boolean;
  phase: 'intro' | 'starting' | 'chatting';
  lead?: Lead;
  conversationId?: string;
  status: ConversationStatus;
  messages: Message[];
  qualification?: Qualification;
  sending: boolean;
  error?: 'start' | 'send' | 'viewing';
  unit?: UnitContext;
  showViewingPicker: boolean;
  viewing?: Viewing;
  /**
   * Bumped by every local change to the thread (start, send, reply, handoff, booking, failure). A background
   * sync carries the version it was requested at and is dropped if the thread changed while it was in flight,
   * so a stale fetch can never wipe out messages that arrived in the meantime.
   */
  version: number;
}

export const initialChatState: ChatState = {
  open: false,
  phase: 'intro',
  status: 'bot',
  messages: [],
  sending: false,
  showViewingPicker: false,
  version: 0,
};

export type ChatAction =
  | { type: 'open'; unit?: UnitContext }
  | { type: 'close' }
  | { type: 'start' }
  | { type: 'started'; lead: Lead; conversation: Conversation }
  | { type: 'send'; message: Message }
  | { type: 'received'; tempId: string; response: SendMessageResponse }
  | { type: 'handoff'; conversation: Conversation }
  | { type: 'synced'; conversation: Conversation; version: number }
  | { type: 'showViewingPicker'; show: boolean }
  | { type: 'viewingBooked'; viewing: Viewing; confirmation: Message }
  | { type: 'failed'; error: NonNullable<ChatState['error']>; tempId?: string };

export function chatReducer(s: ChatState, a: ChatAction): ChatState {
  switch (a.type) {
    case 'open':
      // Keep an existing conversation; only adopt the unit context before the chat starts.
      return { ...s, open: true, unit: s.phase === 'intro' ? (a.unit ?? s.unit) : s.unit };
    case 'close':
      return { ...s, open: false };
    case 'start':
      return { ...s, phase: 'starting', error: undefined };
    case 'started':
      return {
        ...s,
        version: s.version + 1,
        phase: 'chatting',
        lead: a.lead,
        conversationId: a.conversation.id,
        status: a.conversation.status,
        messages: a.conversation.messages,
        qualification: a.lead.qualification,
      };
    case 'send':
      return { ...s, version: s.version + 1, sending: true, error: undefined, showViewingPicker: false, messages: [...s.messages, a.message] };
    case 'received':
      return {
        ...s,
        version: s.version + 1,
        sending: false,
        status: a.response.status,
        qualification: a.response.qualification,
        // Replace the optimistic buyer message with the server's copy + replies.
        messages: [...s.messages.filter((m) => m.id !== a.tempId), ...a.response.messages],
      };
    case 'handoff':
      return { ...s, version: s.version + 1, status: a.conversation.status, messages: a.conversation.messages, showViewingPicker: false };
    case 'synced': {
      // A periodic re-fetch: brings in what a salesperson wrote from the dashboard (human takeover).
      if (a.conversation.id !== s.conversationId || a.version !== s.version) return s;
      const messages = mergeSynced(s.messages, a.conversation.messages);
      if (a.conversation.status === s.status && messages === s.messages) return s;
      return { ...s, status: a.conversation.status, messages };
    }
    case 'showViewingPicker':
      return { ...s, showViewingPicker: a.show };
    case 'viewingBooked':
      return { ...s, version: s.version + 1, viewing: a.viewing, showViewingPicker: false, messages: [...s.messages, a.confirmation] };
    case 'failed':
      return {
        ...s,
        version: s.version + 1,
        sending: false,
        error: a.error,
        phase: a.error === 'start' ? 'intro' : s.phase,
        messages: a.tempId ? s.messages.filter((m) => m.id !== a.tempId) : s.messages,
      };
  }
}

/**
 * The server's thread, plus what only exists in this widget: an optimistic buyer message still in flight
 * (`tmp_`) and local confirmations (`local_`). Returns `current` unchanged when nothing new arrived.
 */
export function mergeSynced(current: Message[], server: Message[]): Message[] {
  const known = new Set(server.map((m) => m.id));
  const localOnly = current.filter((m) => !known.has(m.id) && (m.id.startsWith('tmp_') || m.id.startsWith('local_')));
  const serverInCurrent = current.filter((m) => known.has(m.id)).length;
  if (serverInCurrent === server.length && current.length === server.length + localOnly.length) return current;
  return [...server, ...localOnly].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

/**
 * How often the open widget re-fetches the conversation: often while a salesperson has it (their replies
 * only arrive this way), less often while the bot does (to notice a takeover); never once closed.
 */
export function syncIntervalMs(s: Pick<ChatState, 'open' | 'phase' | 'status'>): number | null {
  if (!s.open || s.phase !== 'chatting' || s.status === 'closed') return null;
  return s.status === 'human' ? 5_000 : 15_000;
}

/** Quick replies are only offered on the latest assistant message while the bot is in charge. */
export function activeQuickReplies(s: ChatState) {
  const last = s.messages[s.messages.length - 1];
  if (!last || last.role !== 'assistant' || s.status !== 'bot' || s.sending) return [];
  return last.quickReplies ?? [];
}

/** Next three days, two slots each, in Dubai time (+04:00). */
export function viewingSlots(from: Date): string[] {
  const out: string[] = [];
  for (let d = 1; d <= 3; d++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d);
    const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    out.push(`${ymd}T11:00:00+04:00`, `${ymd}T17:00:00+04:00`);
  }
  return out;
}
