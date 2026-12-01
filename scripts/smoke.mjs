#!/usr/bin/env node
// Post-deploy smoke test. No dependencies; Node 22+.
//
//   API_URL=https://gsc-api.onrender.com \
//   WEB_URL=https://<web>.vercel.app DASHBOARD_URL=https://<dashboard>.vercel.app \
//   STAFF_API_TOKEN=... WHATSAPP_VERIFY_TOKEN=... pnpm smoke
//
// Only API_URL is required; each other variable switches on the checks that need it.
// Writes ONE lead named "Smoke Test" (it shows on the dashboard); pass --read-only to skip that.
// Values come from the environment, never from the command line, so tokens stay out of shell history.

const env = process.env;
const API = env.API_URL?.replace(/\/$/, '');
const WEB = env.WEB_URL?.replace(/\/$/, '');
const DASH = env.DASHBOARD_URL?.replace(/\/$/, '');
const TOKEN = env.STAFF_API_TOKEN;
const VERIFY = env.WHATSAPP_VERIFY_TOKEN;
const PROJECT = env.DEFAULT_PROJECT_ID || 'prj_azure_crest';
const READ_ONLY = process.argv.includes('--read-only');

if (!API) {
  console.error(
    'Set API_URL (and optionally WEB_URL, DASHBOARD_URL, STAFF_API_TOKEN, WHATSAPP_VERIFY_TOKEN).',
  );
  process.exit(2);
}

let failures = 0;
const results = [];
async function check(name, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    results.push(`✓ ${name}${note ? ` (${note})` : ''} ${Date.now() - t0}ms`);
  } catch (err) {
    failures++;
    results.push(`✗ ${name}: ${err instanceof Error ? err.message : err}`);
  }
  console.log(results.at(-1));
}
const skip = (name, why) => console.log(`- ${name}: skipped (${why})`);
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const staff = TOKEN ? { authorization: `Bearer ${TOKEN}` } : {};
async function json(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}, not JSON: ${text.slice(0, 120)}`);
  }
}

// Render's free tier sleeps after 15 min idle: the first request can take ~60s while it wakes.
await check('API is up (/health)', async () => {
  const deadline = Date.now() + 120_000;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${API}/health`, { signal: AbortSignal.timeout(30_000) });
      const body = await json(res);
      assert(res.ok && body.ok, `HTTP ${res.status} ${JSON.stringify(body)}`);
      return `store=${body.store} channel=${body.channel} llm=${body.llm}`;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw new Error(`not healthy after 120s: ${last}`);
});

await check('project + sample-data flag', async () => {
  const res = await fetch(`${API}/projects/${PROJECT}`);
  const { project } = await json(res);
  assert(res.ok, `HTTP ${res.status}`);
  assert(project?.sample === true, 'project is not marked as sample data');
  const { units } = await json(await fetch(`${API}/projects/${PROJECT}/units`));
  const n = units?.length ?? 0;
  assert(n > 0, 'no units: run `pnpm db:setup` against this database');
  return `${n} units`;
});

await check('staff endpoints refuse requests without the token', async () => {
  const res = await fetch(`${API}/leads`);
  assert(res.status === 401, `GET /leads without a token returned ${res.status}, expected 401`);
});

if (TOKEN)
  await check('staff endpoints accept the token', async () => {
    const res = await fetch(`${API}/salespeople`, { headers: staff });
    assert(res.ok, `HTTP ${res.status}: is STAFF_API_TOKEN the same value as on the API host?`);
    return `${(await json(res)).salespeople.length} salespeople`;
  });
else skip('staff endpoints accept the token', 'STAFF_API_TOKEN not set');

if (READ_ONLY) skip('widget flow', '--read-only');
else
  await check('widget flow: consent → lead → instant reply', async () => {
    const res = await fetch(`${API}/leads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(WEB ? { origin: WEB } : {}) },
      body: JSON.stringify({
        projectId: PROJECT,
        locale: 'en',
        name: 'Smoke Test',
        consent: true,
        consentText: 'Smoke test: automated post-deploy check',
      }),
    });
    const created = await json(res);
    assert(res.status === 201 || res.ok, `POST /leads → ${res.status} ${JSON.stringify(created)}`);
    const id = created.conversation.id;
    const t0 = Date.now();
    const sent = await fetch(`${API}/conversations/${id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Hi, I am looking for a 2 bedroom with sea view, budget 2.5M' }),
    });
    const reply = await json(sent);
    assert(sent.ok, `POST message → ${sent.status} ${JSON.stringify(reply)}`);
    const bot = reply.messages.filter((m) => m.role !== 'buyer');
    assert(bot.length > 0, 'no instant reply');
    return `lead ${created.lead.id}, reply in ${Date.now() - t0}ms`;
  });

if (WEB)
  await check('CORS allows the website origin', async () => {
    const res = await fetch(`${API}/leads`, {
      method: 'OPTIONS',
      headers: {
        origin: WEB,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    const allowed = res.headers.get('access-control-allow-origin');
    assert(
      allowed === WEB || allowed === '*',
      `allow-origin=${allowed}: add ${WEB} to CORS_ORIGINS on the API`,
    );
  });
else skip('CORS allows the website origin', 'WEB_URL not set');

if (TOKEN)
  await check('live feed (SSE) streams', async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const res = await fetch(`${API}/events/stream`, { headers: staff, signal: ctrl.signal });
      assert(res.ok, `HTTP ${res.status}`);
      assert(
        res.headers.get('content-type')?.startsWith('text/event-stream'),
        'not an event stream',
      );
      const { value } = await res.body.getReader().read();
      assert(new TextDecoder().decode(value).includes('retry:'), 'no SSE preamble');
    } finally {
      clearTimeout(timer);
      ctrl.abort();
    }
  });
else skip('live feed (SSE) streams', 'STAFF_API_TOKEN not set');

if (VERIFY)
  await check('WhatsApp webhook verification', async () => {
    const q = (token) =>
      `${API}/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=4242&hub.verify_token=${encodeURIComponent(token)}`;
    const ok = await fetch(q(VERIFY));
    assert(ok.ok && (await ok.text()) === '4242', `right token → HTTP ${ok.status}`);
    const bad = await fetch(q('wrong-token'));
    assert(bad.status === 403, `wrong token → HTTP ${bad.status}, expected 403`);
  });
else skip('WhatsApp webhook verification', 'WHATSAPP_VERIFY_TOKEN not set');

if (WEB)
  await check('website loads', async () => {
    const res = await fetch(WEB);
    assert(res.ok, `HTTP ${res.status}`);
  });
else skip('website loads', 'WEB_URL not set');

if (DASH) {
  await check('dashboard asks for sign-in', async () => {
    const res = await fetch(`${DASH}/`, { redirect: 'manual' });
    const to = res.headers.get('location') ?? '';
    assert(
      res.status >= 300 && res.status < 400 && to.includes('/login'),
      `GET / → ${res.status}${to ? ` → ${to}` : ''}: the dashboard is open to anyone, set DASHBOARD_PASSWORD`,
    );
    const login = await fetch(new URL(to, DASH));
    assert(login.ok, `login page HTTP ${login.status}`);
  });
  await check('dashboard live feed needs a session', async () => {
    const res = await fetch(`${DASH}/api/stream`);
    assert(res.status === 401, `GET /api/stream without a session → ${res.status}, expected 401`);
  });
} else skip('dashboard', 'DASHBOARD_URL not set');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
