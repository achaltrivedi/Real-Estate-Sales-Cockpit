import type { Conversation, Lead, Message } from '@gsc/contracts';
import { describe, expect, it } from 'vitest';
import { activeQuickReplies, chatReducer, initialChatState, mergeSynced, syncIntervalMs, viewingSlots } from './state';

const msg = (over: Partial<Message>): Message => ({
  id: 'm',
  conversationId: 'c',
  role: 'assistant',
  channel: 'web',
  text: 'hi',
  createdAt: '2026-11-27T10:00:00Z',
  ...over,
});
const qualification = { score: 0, isQualified: false, missing: [] as never[] };
const lead = { id: 'l', qualification } as unknown as Lead;
const conversation: Conversation = {
  id: 'c',
  leadId: 'l',
  status: 'bot',
  messages: [msg({ id: 'g', quickReplies: [{ id: 'purpose:investor', label: 'Investment' }] })],
};

describe('chat state', () => {
  it('keeps unit context from the enquiry that opened it, until the chat starts', () => {
    const s = chatReducer(initialChatState, { type: 'open', unit: { unitId: 'u1', unitCode: 'T1-0301' } });
    expect(s.unit?.unitCode).toBe('T1-0301');
    const started = chatReducer(chatReducer(s, { type: 'start' }), { type: 'started', lead, conversation });
    const reopened = chatReducer(started, { type: 'open', unit: { unitId: 'u2', unitCode: 'T2-0501' } });
    expect(reopened.unit?.unitId).toBe('u1');
  });

  it('shows the instant reply and its quick replies after start', () => {
    const s = chatReducer(initialChatState, { type: 'started', lead, conversation });
    expect(s.phase).toBe('chatting');
    expect(activeQuickReplies(s).map((q) => q.id)).toEqual(['purpose:investor']);
  });

  it('replaces the optimistic message with the server response', () => {
    let s = chatReducer(initialChatState, { type: 'started', lead, conversation });
    s = chatReducer(s, { type: 'send', message: msg({ id: 'tmp', role: 'buyer', text: 'Investment' }) });
    expect(activeQuickReplies(s)).toEqual([]);
    s = chatReducer(s, {
      type: 'received',
      tempId: 'tmp',
      response: { messages: [msg({ id: 'b', role: 'buyer' }), msg({ id: 'r' })], qualification, status: 'bot' },
    });
    expect(s.messages.map((m) => m.id)).toEqual(['g', 'b', 'r']);
    expect(s.sending).toBe(false);
  });

  it('rolls back the optimistic message when sending fails', () => {
    let s = chatReducer(initialChatState, { type: 'started', lead, conversation });
    s = chatReducer(s, { type: 'send', message: msg({ id: 'tmp', role: 'buyer' }) });
    s = chatReducer(s, { type: 'failed', error: 'send', tempId: 'tmp' });
    expect(s.messages.map((m) => m.id)).toEqual(['g']);
    expect(s.error).toBe('send');
  });

  it('hides quick replies once a human has taken over', () => {
    const s = chatReducer(chatReducer(initialChatState, { type: 'started', lead, conversation }), {
      type: 'handoff',
      conversation: { ...conversation, status: 'human' },
    });
    expect(activeQuickReplies(s)).toEqual([]);
  });

  it('offers six Dubai-time viewing slots over the next three days', () => {
    const slots = viewingSlots(new Date(2026, 10, 27));
    expect(slots).toHaveLength(6);
    expect(slots[0]).toBe('2026-11-28T11:00:00+04:00');
  });

  it('brings in a salesperson reply and the takeover on sync', () => {
    let s = chatReducer(initialChatState, { type: 'started', lead, conversation });
    s = chatReducer(s, {
      type: 'synced',
      version: s.version,
      conversation: {
        ...conversation,
        status: 'human',
        messages: [...conversation.messages, msg({ id: 'a1', role: 'agent', text: 'Hello, Sara here', createdAt: '2026-11-27T10:05:00Z' })],
      },
    });
    expect(s.status).toBe('human');
    expect(s.messages.map((m) => m.id)).toEqual(['g', 'a1']);
    expect(activeQuickReplies(s)).toEqual([]);
  });

  it('keeps local-only messages and returns the same state when nothing changed', () => {
    let s = chatReducer(initialChatState, { type: 'started', lead, conversation });
    s = chatReducer(s, { type: 'send', message: msg({ id: 'tmp_1', role: 'buyer', createdAt: '2026-11-27T10:06:00Z' }) });
    const local = msg({ id: 'local_v', role: 'system', createdAt: '2026-11-27T10:03:00Z' });
    const server = [...conversation.messages, msg({ id: 'a1', role: 'agent', createdAt: '2026-11-27T10:04:00Z' })];
    expect(mergeSynced([...s.messages, local], server).map((m) => m.id)).toEqual(['g', 'local_v', 'a1', 'tmp_1']);
    const same = chatReducer(s, { type: 'synced', conversation, version: s.version });
    expect(same).toBe(s);
    expect(chatReducer(s, { type: 'synced', version: s.version, conversation: { ...conversation, id: 'other', status: 'human' } })).toBe(s);
  });

  it('ignores a sync that was requested before the latest send came back', () => {
    let s = chatReducer(initialChatState, { type: 'started', lead, conversation });
    const asked = s.version; // background fetch goes out here, with the pre-send thread
    s = chatReducer(s, { type: 'send', message: msg({ id: 'tmp_1', role: 'buyer', createdAt: '2026-11-27T10:06:00Z' }) });
    s = chatReducer(s, {
      type: 'received',
      tempId: 'tmp_1',
      response: {
        status: 'bot',
        qualification: lead.qualification,
        messages: [msg({ id: 'b1', role: 'buyer', createdAt: '2026-11-27T10:06:00Z' }), msg({ id: 'r1', role: 'assistant', createdAt: '2026-11-27T10:06:01Z' })],
      } as never,
    });
    // ...and resolves now, without b1/r1: the thread must stay as it is.
    const after = chatReducer(s, { type: 'synced', conversation, version: asked });
    expect(after).toBe(s);
    expect(after.messages.map((m) => m.id)).toEqual(['g', 'b1', 'r1']);
  });

  it('polls faster during a takeover and not at all when closed', () => {
    expect(syncIntervalMs({ open: true, phase: 'chatting', status: 'human' })).toBe(5_000);
    expect(syncIntervalMs({ open: true, phase: 'chatting', status: 'bot' })).toBe(15_000);
    expect(syncIntervalMs({ open: false, phase: 'chatting', status: 'human' })).toBeNull();
    expect(syncIntervalMs({ open: true, phase: 'intro', status: 'bot' })).toBeNull();
    expect(syncIntervalMs({ open: true, phase: 'chatting', status: 'closed' })).toBeNull();
  });
});
