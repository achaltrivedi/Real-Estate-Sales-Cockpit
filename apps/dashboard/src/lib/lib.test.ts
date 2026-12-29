import { describe, expect, it } from 'vitest';
import { funnelSteps, qualifiedShare } from '../features/funnel/metrics';
import { ApiClientError, apiFailure } from './api';
import { dubaiDayKey, dubaiLocalToIso, formatBudget, waLink } from './format';
import { DICTS } from './i18n';
import { accessMode, createSession, passwordMatches, safeNextPath, verifySession } from './session';

describe('apiFailure', () => {
  it('tells a sleeping host from a refused token and a real error', () => {
    expect(apiFailure(new ApiClientError(502, null))).toBe('waking');
    expect(apiFailure(new TypeError('fetch failed'))).toBe('waking');
    expect(apiFailure(new DOMException('timed out', 'TimeoutError'))).toBe('waking');
    expect(apiFailure(new ApiClientError(401, null))).toBe('token');
    expect(apiFailure(new ApiClientError(500, null))).toBe('error');
    expect(apiFailure(new Error('bad response shape'))).toBe('error');
  });
});

describe('session', () => {
  it('accepts its own cookie until it expires, and nothing else', async () => {
    const now = Date.parse('2026-03-10T10:00:00Z');
    const cookie = await createSession('team-password', now);
    expect(await verifySession('team-password', cookie, now)).toBe(true);
    expect(await verifySession('team-password', cookie, now + 8 * 86_400_000)).toBe(false);
    expect(await verifySession('other-password', cookie, now)).toBe(false);
    const [exp, sig] = cookie.split('.');
    expect(await verifySession('team-password', `${Number(exp) + 999}.${sig}`, now)).toBe(false);
    for (const junk of [undefined, '', 'x', '1.2.3', 'abc.def'])
      expect(await verifySession('team-password', junk, now)).toBe(false);
  });
  it('checks the password', async () => {
    expect(await passwordMatches('s3cret', 's3cret')).toBe(true);
    expect(await passwordMatches('s3cret', 's3cret ')).toBe(false);
    expect(await passwordMatches('s3cret', '')).toBe(false);
  });
  it('locks a hosted dashboard that has no password instead of serving it open', () => {
    expect(accessMode('pw', true)).toBe('password');
    expect(accessMode('', true)).toBe('locked');
    expect(accessMode(undefined, false)).toBe('open');
  });
  it('only redirects to same-site paths after sign-in', () => {
    expect(safeNextPath('/leads/lead_1?x=1')).toBe('/leads/lead_1?x=1');
    for (const bad of ['//evil.example', 'https://evil.example', undefined, 42])
      expect(safeNextPath(bad)).toBe('/');
  });
});

describe('funnel metrics', () => {
  it('computes bar length and step conversion', () => {
    const steps = funnelSteps([
      { bucket: 'lead', count: 20 },
      { bucket: 'qualified', count: 10 },
      { bucket: 'viewing', count: 0 },
      { bucket: 'reservation', count: 0 },
    ]);
    expect(steps.map((s) => s.ofTotal)).toEqual([1, 0.5, 0, 0]);
    expect(steps.map((s) => s.ofPrevious)).toEqual([null, 0.5, 0, null]);
  });
  it('handles an empty funnel', () => {
    expect(funnelSteps([{ bucket: 'lead', count: 0 }])[0]).toMatchObject({
      ofTotal: 0,
      ofPrevious: null,
    });
    expect(qualifiedShare([])).toBeNull();
  });
});

describe('format', () => {
  it('reads datetime-local input as Dubai time', () => {
    expect(dubaiLocalToIso('2026-03-12T17:00')).toBe('2026-03-12T13:00:00.000Z');
    expect(dubaiLocalToIso('')).toBeNull();
    expect(dubaiLocalToIso('2026-13-45T99:00')).toBeNull();
  });
  it('groups by the Dubai calendar day, not UTC', () => {
    expect(dubaiDayKey('2026-03-12T21:30:00.000Z')).toBe('2026-03-13'); // 01:30 in Dubai
  });
  it('formats budgets compactly in both languages', () => {
    expect(formatBudget(1_000_000, 2_500_000, 'en')).toBe('AED 1M – 2.5M');
    expect(formatBudget(undefined, undefined, 'en')).toBeUndefined();
    expect(formatBudget(undefined, 5_000_000, 'ar')).toBe('د.إ 5 مليون');
    expect(formatBudget(1_400_000, 2_000_000, 'ar')).toBe('د.إ 1.4 مليون – 2 مليون');
    expect(formatBudget(750_000, 750_000, 'en')).toBe('AED 750K');
  });
  it('builds wa.me links from E.164', () =>
    expect(waLink('+971 50 123')).toBe('https://wa.me/97150123'));
});

describe('i18n', () => {
  const keys = (o: object, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' && v ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
    );
  it('Arabic covers every English string, with no empty values', () => {
    expect(keys(DICTS.ar).sort()).toEqual(keys(DICTS.en).sort());
    const values = (o: object): string[] =>
      Object.values(o).flatMap((v) => (typeof v === 'object' ? values(v) : [v as string]));
    expect(values(DICTS.ar).filter((v) => !v.trim())).toEqual([]);
  });
});
