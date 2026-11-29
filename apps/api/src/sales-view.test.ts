import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  AgentMessageResponse,
  Conversation,
  CreateLeadResponse,
  FunnelResponse,
  LeadDetailResponse,
  LeadNote,
  LeadsResponse,
  LiveEvent,
  SalespeopleResponse,
  Viewing,
  ViewingsResponse,
} from '@gsc/contracts';
import { loadSeed, seedDatabase, type DbHandle } from '@gsc/db';
import { createTestDb, resetLeadData } from '@gsc/db/testing';
import { MockChannel, type OutboundMessage } from '@gsc/messaging';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { JobScheduler, MemoryJobStore, PostgresJobStore, type JobStore } from './scheduler';
import { buildDeps, buildServer } from './server';
import { MemoryStore } from './store/memory';
import { PostgresStore } from './store/postgres';
import type { Store } from './store/store';

const H = 3_600_000;
const TOKEN = 'staff-token-for-tests-0123456789';
const AUTH = { authorization: `Bearer ${TOKEN}` };

class FlakyChannel extends MockChannel {
  failNext = 0;
  override async send(msg: OutboundMessage) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('WhatsApp send failed: 503');
    }
    return super.send(msg);
  }
}

let pg: DbHandle | undefined;
// Boot the in-process Postgres once per file, outside any test's 5s budget: under a parallel
// `pnpm test` several PGlite instances start at once and a cold boot can take >5s.
beforeAll(async () => {
  pg = await createTestDb();
  await seedDatabase(pg.db, loadSeed());
}, 60_000);
afterAll(() => pg?.close());

const drivers: [string, () => Promise<{ store: Store; jobs: JobStore }>][] = [
  ['memory', async () => ({ store: new MemoryStore(loadSeed()), jobs: new MemoryJobStore() })],
  [
    'postgres',
    async () => {
      await resetLeadData(pg!.db);
      return { store: new PostgresStore(pg!.db), jobs: new PostgresJobStore(pg!.db) };
    },
  ],
];

async function setup(makeStores: () => Promise<{ store: Store; jobs: JobStore }>) {
  let t = new Date('2026-03-10T10:00:00+04:00').getTime();
  const now = () => new Date(t);
  const cfg = loadConfig({ NODE_ENV: 'test', STAFF_API_TOKEN: TOKEN });
  const { store, jobs } = await makeStores();
  const channel = new FlakyChannel();
  const scheduler = new JobScheduler(jobs, {
    followUpDelaysMs: [1 * H, 24 * H, 72 * H],
    quietHours: cfg.quietHours,
    timeZone: cfg.timeZone,
    now,
  });
  const app = await buildServer({ ...buildDeps({}, cfg), store, channel, scheduler }, cfg, { now });

  /** Dashboard call: always carries the staff token. */
  const staff = async (method: InjectOptions['method'], url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload, headers: AUTH });
    return { status: res.statusCode, body: res.json() as unknown };
  };
  const widgetLead = async (over: Record<string, unknown> = {}) =>
    CreateLeadResponse.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/leads',
          payload: {
            projectId: 'prj_azure_crest',
            locale: 'ar',
            name: 'سارة (عينة)',
            phone: '+971500000009',
            consent: true,
            consentText: 'أوافق على التواصل بخصوص هذا المشروع التجريبي.',
            ...over,
          },
        })
      ).json(),
    );
  const buyerSays = async (conversationId: string, text: string, quickReplyId?: string) =>
    (
      await app.inject({
        method: 'POST',
        url: `/conversations/${conversationId}/messages`,
        payload: { text, quickReplyId },
      })
    ).json() as { messages: { role: string }[]; status: string };
  const whatsapp = (from: string, text: string) =>
    app.inject({
      method: 'POST',
      url: '/webhooks/whatsapp',
      payload: {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    {
                      from,
                      id: `wamid.${randomUUID()}`,
                      timestamp: '1773122400',
                      type: 'text',
                      text: { body: text },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    });
  return {
    app,
    jobs,
    channel,
    staff,
    widgetLead,
    buyerSays,
    whatsapp,
    advance: (ms: number) => (t += ms),
  };
}

const QUALIFY = ['purpose:investor', 'unitType:2br', 'budget:1000000-2500000', 'timeline:now'];

describe('staff auth (STAFF_API_TOKEN)', () => {
  it('locks the sales-team endpoints and leaves the widget endpoints public', async () => {
    const { app, widgetLead } = await setup(drivers[0]![1]);
    const { lead, conversation } = await widgetLead();

    for (const url of [
      '/leads',
      `/leads/${lead.id}`,
      '/salespeople',
      '/viewings',
      '/metrics/funnel',
    ]) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
      expect(
        (await app.inject({ method: 'GET', url, headers: { authorization: 'Bearer wrong' } }))
          .statusCode,
      ).toBe(401);
      expect((await app.inject({ method: 'GET', url, headers: AUTH })).statusCode, url).toBe(200);
    }
    const agentReply = await app.inject({
      method: 'POST',
      url: `/conversations/${conversation.id}/agent-messages`,
      payload: { text: 'hi' },
    });
    expect(agentReply.statusCode).toBe(401);
    expect(agentReply.json()).toEqual({ error: 'Unauthorized' });
    expect((await app.inject({ method: 'GET', url: '/events/stream' })).statusCode).toBe(401);

    // Buyer side needs no token.
    expect(
      (await app.inject({ method: 'GET', url: `/conversations/${conversation.id}` })).statusCode,
    ).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/projects/prj_azure_crest' })).statusCode).toBe(
      200,
    );
  });
});

describe.each(drivers)('sales view [%s store]', (_name, makeStores) => {
  it('the founder watches a lead go from widget to site visit, and an agent takes over', async () => {
    const { staff, widgetLead, buyerSays, jobs } = await setup(makeStores);
    const { lead, conversation } = await widgetLead();
    for (const id of QUALIFY) await buyerSays(conversation.id, id, id);

    // Agent picker + "my leads".
    const team = SalespeopleResponse.parse((await staff('GET', '/salespeople')).body).salespeople;
    expect(team.map((s) => s.id)).toContain('sp_omar');
    const all = LeadsResponse.parse((await staff('GET', '/leads')).body).leads;
    const owner = all[0]!.assignedToId!;
    expect(all[0]).toMatchObject({ id: lead.id, stage: 'qualified', locale: 'ar' });
    expect(team.find((s) => s.id === owner)!.languages).toContain('ar');
    const mine = LeadsResponse.parse((await staff('GET', `/leads?assignedToId=${owner}`)).body);
    expect(mine.leads.map((l) => l.id)).toEqual([lead.id]);
    const other = team.find((s) => s.id !== owner)!.id;
    expect(
      LeadsResponse.parse((await staff('GET', `/leads?assignedToId=${other}`)).body).leads,
    ).toEqual([]);
    expect(LeadsResponse.parse((await staff('GET', '/leads?source=whatsapp')).body).leads).toEqual(
      [],
    );

    // Human takeover: the agent's Arabic reply lands in the widget conversation, the bot goes quiet.
    const reply = await staff('POST', `/conversations/${conversation.id}/agent-messages`, {
      text: 'أهلاً سارة، أنا من فريق المبيعات. متى يناسبك الاتصال؟',
      authorId: owner,
    });
    expect(reply.status).toBe(200);
    const sent = AgentMessageResponse.parse(reply.body);
    expect(sent).toMatchObject({ status: 'human', delivery: 'web' });
    expect(sent.message).toMatchObject({ role: 'agent', channel: 'web', authorId: owner });
    const quiet = await buyerSays(conversation.id, 'بعد الساعة ٦ مساءً');
    expect(quiet.status).toBe('human');
    expect(quiet.messages.map((m) => m.role)).toEqual(['buyer']); // no bot reply
    expect((await jobs.listForLead(lead.id)).filter((j) => j.status === 'pending')).toEqual([]);

    // Internal notes (never part of the conversation).
    const note = await staff('POST', `/leads/${lead.id}/notes`, {
      text: '  Prefers a high floor, call after 6pm ',
      authorId: owner,
    });
    expect(LeadNote.parse(note.body)).toMatchObject({
      text: 'Prefers a high floor, call after 6pm',
    });
    expect((await staff('POST', `/leads/${lead.id}/notes`, { text: '   ' })).status).toBe(400);
    expect(
      (await staff('POST', `/leads/${lead.id}/notes`, { text: 'x', authorId: 'sp_nobody' })).status,
    ).toBe(400);

    // Site visit: booked → no-show (back to qualified) → re-booked → done (viewed).
    const booked = await staff('POST', '/viewings', {
      leadId: lead.id,
      unitId: 'unit_t1_0301',
      startsAt: '2026-03-12T17:00:00+04:00',
      mode: 'in_person',
    });
    const visit = Viewing.parse(booked.body);
    expect(visit).toMatchObject({ salespersonId: owner, startsAt: '2026-03-12T13:00:00.000Z' });
    const myVisits = ViewingsResponse.parse(
      (await staff('GET', `/viewings?salespersonId=${owner}&status=booked`)).body,
    ).viewings;
    expect(myVisits.map((v) => v.id)).toEqual([visit.id]);

    const stageOf = async () =>
      LeadDetailResponse.parse((await staff('GET', `/leads/${lead.id}`)).body).lead.stage;
    expect(await stageOf()).toBe('viewing_booked');
    expect((await staff('PATCH', `/viewings/${visit.id}`, { status: 'no_show' })).status).toBe(200);
    expect(await stageOf()).toBe('qualified');
    await staff('PATCH', `/viewings/${visit.id}`, {
      status: 'booked',
      startsAt: '2026-03-14T11:00:00+04:00',
    });
    expect(await stageOf()).toBe('viewing_booked');
    const done = Viewing.parse(
      (await staff('PATCH', `/viewings/${visit.id}`, { status: 'done' })).body,
    );
    expect(done).toMatchObject({ status: 'done', startsAt: '2026-03-14T07:00:00.000Z' });
    expect(await stageOf()).toBe('viewed');
    expect((await staff('PATCH', '/viewings/view_nope', { status: 'done' })).status).toBe(404);
    expect((await staff('PATCH', `/viewings/${visit.id}`, {})).status).toBe(400);

    // One call gives the lead page everything, in contract shape.
    const detail = LeadDetailResponse.parse((await staff('GET', `/leads/${lead.id}`)).body);
    expect(detail.conversation.status).toBe('human');
    expect(detail.conversation.messages.filter((m) => m.role === 'agent')).toHaveLength(1);
    expect(detail.viewings.map((v) => v.status)).toEqual(['done']);
    expect(detail.notes).toHaveLength(1);
    expect((await staff('GET', '/leads/lead_nope')).status).toBe(404);

    // Funnel: the lead counts in lead, qualified and viewing.
    const funnel = FunnelResponse.parse((await staff('GET', '/metrics/funnel')).body);
    expect(funnel.buckets.map((b) => b.count)).toEqual([1, 1, 1, 0]);
    expect(funnel.medianFirstResponseMs).not.toBeNull();
  });

  it('hand back to the bot resumes nurture; closing stops it', async () => {
    const { staff, widgetLead, buyerSays, jobs } = await setup(makeStores);
    const { lead, conversation } = await widgetLead({ locale: 'en', name: 'Sample Buyer' });
    const pending = async () =>
      (await jobs.listForLead(lead.id)).filter((j) => j.status === 'pending').length;
    expect(await pending()).toBe(3);

    const human = Conversation.parse(
      (await staff('PATCH', `/conversations/${conversation.id}`, { status: 'human' })).body,
    );
    expect(human.status).toBe('human');
    expect(await pending()).toBe(0);
    const assigned = LeadDetailResponse.parse((await staff('GET', `/leads/${lead.id}`)).body).lead;
    expect(assigned.assignedToId).toBeDefined(); // someone owns a taken-over conversation

    await staff('PATCH', `/conversations/${conversation.id}`, { status: 'bot' });
    expect(await pending()).toBe(3);
    const answered = await buyerSays(conversation.id, 'To live in', 'purpose:end_user');
    expect(answered.messages.map((m) => m.role)).toEqual(['buyer', 'assistant']); // bot is back

    await staff('PATCH', `/conversations/${conversation.id}`, { status: 'closed' });
    expect(await pending()).toBe(0);
    expect((await staff('PATCH', `/conversations/conv_nope`, { status: 'human' })).status).toBe(
      404,
    );
    expect(
      (await staff('PATCH', `/conversations/${conversation.id}`, { status: 'open' })).status,
    ).toBe(400);
  });

  it('agent replies to a WhatsApp buyer go over WhatsApp, inside the 24h window only', async () => {
    const { staff, whatsapp, channel, advance } = await setup(makeStores);
    await whatsapp('971502223344', 'مرحبا');
    const [lead] = LeadsResponse.parse((await staff('GET', '/leads?source=whatsapp')).body).leads;
    channel.outbox.length = 0;

    const say = (text: string) =>
      staff('POST', `/conversations/${lead!.conversationId}/agent-messages`, {
        text,
        authorId: 'sp_omar',
      });
    const ok = AgentMessageResponse.parse((await say('أهلاً، معك عمر')).body);
    expect(ok).toMatchObject({ delivery: 'whatsapp', status: 'human' });
    expect(ok.message.channel).toBe('whatsapp');
    expect(channel.outbox).toEqual([
      expect.objectContaining({ to: '+971502223344', text: 'أهلاً، معك عمر', locale: 'ar' }),
    ]);
    // Taking over assigned the lead to the agent who wrote.
    expect(
      LeadDetailResponse.parse((await staff('GET', `/leads/${lead!.id}`)).body).lead.assignedToId,
    ).toBe('sp_omar');

    channel.failNext = 1;
    expect(AgentMessageResponse.parse((await say('retry me')).body).delivery).toBe('retry_queued');

    advance(25 * H);
    const late = await say('still there?');
    expect(late.status).toBe(409);
    expect((late.body as { error: string }).error).toMatch(/24-hour window/);

    await whatsapp('971502223344', 'STOP');
    const optedOut = await say('one more thing');
    expect(optedOut.status).toBe(409);
    expect((optedOut.body as { error: string }).error).toMatch(/opted out/);
    expect((await say('')).status).toBe(400);
  });
});

describe('live updates (SSE)', () => {
  it('streams a change event for each write, staff only', async () => {
    const { app, widgetLead } = await setup(drivers[0]![1]);
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const ctrl = new AbortController();
    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/events/stream`);
      expect(unauth.status).toBe(401);

      const res = await fetch(`http://127.0.0.1:${port}/events/stream`, {
        headers: AUTH,
        signal: ctrl.signal,
      });
      expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      const { lead } = await widgetLead();

      let buf = '';
      const events: LiveEvent[] = [];
      while (!events.some((e) => e.type === 'lead.created')) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const line of buf.split('\n'))
          if (line.startsWith('data: ')) events.push(LiveEvent.parse(JSON.parse(line.slice(6))));
        buf = buf.slice(buf.lastIndexOf('\n') + 1);
      }
      expect(events.find((e) => e.type === 'lead.created')?.id).toBe(lead.id);
    } finally {
      ctrl.abort();
      await app.close(); // must not hang on the open stream
    }
  });
});
