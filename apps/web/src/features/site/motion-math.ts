/** Pure helpers behind the scroll and reveal effects (unit-tested). */

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Fast start, long soft landing: used for count-ups. */
export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Words of a sentence, whitespace collapsed (scripts without spaces stay one word). */
export const splitWords = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/**
 * Reading progress of a block as it scrolls up the viewport: 0 while its top is still below 88% of the
 * viewport, 1 once its middle has passed 38%. Drives the word-by-word manifesto.
 */
export function readProgress(top: number, height: number, vh: number): number {
  const start = vh * 0.88;
  const end = vh * 0.38 - height / 2;
  return clamp01((start - top) / Math.max(1, start - end));
}

/**
 * Parallax offset in px for an element whose frame is at `top`/`height`: proportional to how far the frame's
 * centre is from the viewport centre, capped at ±`cap`·height so the overscanned image never shows an edge.
 */
export function parallaxOffset(top: number, height: number, vh: number, factor: number, cap = 0.07): number {
  const off = (top + height / 2 - vh / 2) * -factor;
  const lim = height * cap;
  return off < -lim ? -lim : off > lim ? lim : off;
}

/** Progress through a pinned (sticky) section: 0 when it reaches the top, 1 when its end leaves the bottom. */
export function pinProgress(top: number, height: number, vh: number): number {
  return clamp01(-top / Math.max(1, height - vh));
}

/** Ring text: the phrase repeated until it fills `slots` characters (whole repeats only, so the seam lines up). */
export function ringChars(phrase: string, minSlots: number): string[] {
  const chars = Array.from(phrase);
  const reps = Math.max(1, Math.ceil(minSlots / chars.length));
  return Array.from({ length: reps }, () => chars).flat();
}
