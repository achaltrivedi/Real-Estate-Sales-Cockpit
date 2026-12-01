/**
 * The time-of-day clock without three.js, so page UI (the slider) can use it without pulling the 3D bundle in.
 * 18:00 is the golden hour the scene was designed and rendered at.
 */
export const GOLDEN_HOUR = 18;
export const MIN_HOUR = 6.5;
export const MAX_HOUR = 21.5;

export function clampHour(h: number): number {
  return Math.min(MAX_HOUR, Math.max(MIN_HOUR, h));
}

/** "6:30 pm" / "18:30" for the slider label. */
export function formatHour(hour: number, locale: string): string {
  const total = Math.round(clampHour(hour) * 60);
  const d = new Date(2026, 0, 1, Math.floor(total / 60), total % 60);
  return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}
