import type { Locale } from '@gsc/contracts';

/** The project is in Dubai: every time on screen is Dubai time, whatever the viewer's laptop says. */
export const TIME_ZONE = 'Asia/Dubai';
/** Dubai has no daylight saving, so a fixed offset is exact. */
export const DUBAI_OFFSET = '+04:00';

const tag = (l: Locale) => (l === 'ar' ? 'ar-AE' : 'en-GB');

export const formatDateTime = (iso: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

export const formatTime = (iso: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

export const formatDay = (iso: string, l: Locale) =>
  new Intl.DateTimeFormat(tag(l), {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(iso));

/** Calendar day in Dubai (YYYY-MM-DD), for grouping. */
export const dubaiDayKey = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso));

export function formatRelative(iso: string, l: Locale, nowMs = Date.now()): string {
  const s = Math.round((Date.parse(iso) - nowMs) / 1000);
  const rtf = new Intl.RelativeTimeFormat(tag(l), { numeric: 'auto' });
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(s, 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86_400), 'day');
}

/**
 * 2500000 → "2.5M" / "2.5 مليون". Hand-rolled: Intl's compact notation differs between ICU builds
 * (Windows "1M", Linux "1m"), and a budget column must look the same everywhere.
 */
function compact(n: number, l: Locale): string {
  const [div, unit] =
    n >= 1_000_000
      ? [1_000_000, l === 'ar' ? ' مليون' : 'M']
      : n >= 1_000
        ? [1_000, l === 'ar' ? ' ألف' : 'K']
        : [1, ''];
  return `${new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(n / div)}${unit}`;
}

/** "AED 1M – 2.5M": compact budgets read faster in a table than full figures. */
export function formatBudget(min: number | undefined, max: number | undefined, l: Locale) {
  if (max === undefined) return undefined;
  const aed = l === 'ar' ? 'د.إ' : 'AED';
  return min !== undefined && min !== max
    ? `${aed} ${compact(min, l)} – ${compact(max, l)}`
    : `${aed} ${compact(max, l)}`;
}

export const formatPercent = (ratio: number, l: Locale) =>
  new Intl.NumberFormat(tag(l), { style: 'percent', maximumFractionDigits: 0 }).format(ratio);

/** `<input type="datetime-local">` value (Dubai wall clock) → ISO with offset. */
export function dubaiLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const d = new Date(`${local}:00${DUBAI_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** wa.me wants digits only. */
export const waLink = (e164: string) => `https://wa.me/${e164.replace(/\D/g, '')}`;
