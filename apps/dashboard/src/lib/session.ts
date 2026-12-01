/**
 * Dashboard sign-in: one shared password (DASHBOARD_PASSWORD) → signed, expiring cookie.
 * Web Crypto only, so the same code runs in middleware (edge) and server actions (node).
 * No password configured = open dashboard, but only locally: a hosted deployment locks itself (accessMode).
 */
export const SESSION_COOKIE = 'gsc_session';
export const SESSION_TTL_S = 7 * 24 * 3600;

const enc = new TextEncoder();

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time for equal lengths; length itself is not secret (hex digests). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createSession(secret: string, nowMs = Date.now()): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_S;
  return `${exp}.${await hmacHex(secret, `session:${exp}`)}`;
}

export async function verifySession(
  secret: string,
  value: string | undefined,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!value) return false;
  const [expStr, sig] = value.split('.');
  const exp = Number(expStr);
  if (!sig || !Number.isInteger(exp) || exp * 1000 < nowMs) return false;
  return safeEqual(sig, await hmacHex(secret, `session:${exp}`));
}

/** Compares a typed password with the configured one without leaking it through timing. */
export async function passwordMatches(secret: string, typed: string): Promise<boolean> {
  return safeEqual(await hmacHex(secret, `pw:${typed}`), await hmacHex(secret, `pw:${secret}`));
}

/** Only same-site relative paths, so ?next= can't bounce a signed-in user to another site. */
export function safeNextPath(next: unknown): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

/**
 * open = local dev without a password; password = sign-in required; locked = deployed on a host
 * (Vercel sets VERCEL=1) without DASHBOARD_PASSWORD, so lead data is refused rather than served to anyone.
 */
export function accessMode(
  password: string | undefined = process.env.DASHBOARD_PASSWORD,
  hosted: boolean = !!process.env.VERCEL,
): 'open' | 'password' | 'locked' {
  if (password) return 'password';
  return hosted ? 'locked' : 'open';
}
