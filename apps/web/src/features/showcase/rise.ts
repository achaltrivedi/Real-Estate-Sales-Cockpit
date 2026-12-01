/**
 * "Watch it rise": the construction sequence rendered by assets/models/source/rise.py (one still per stage, in
 * landscape and portrait) and scrubbed by scroll. Keep RISE_FRAMES and RISE_CHAPTERS in sync with FRAMES and
 * CHAPTERS there (rise.test.ts checks them against the generated manifest).
 */
export const RISE_BASE = '/rise';
export const RISE_FRAMES = 38;

export const RISE_CHAPTERS = [
  { id: 'ground', frame: 0 },
  { id: 'foundations', frame: 1 },
  { id: 'frame', frame: 4 },
  { id: 'facade', frame: 12 },
  { id: 'topped', frame: 26 },
  { id: 'finished', frame: 30 },
  { id: 'evening', frame: 33 },
  { id: 'night', frame: 36 },
] as const;
export type RiseChapterId = (typeof RISE_CHAPTERS)[number]['id'];

/** Scroll held still at either end of the track, so the first and last stills can be read. */
const LEAD_IN = 0.03;
const HOLD = 0.07;

export function riseFile(frame: number): string {
  return `rise-${String(frame).padStart(2, '0')}.webp`;
}

/** Scroll progress through the pinned track (0..1) -> fractional frame (0..RISE_FRAMES-1). */
export function frameAt(progress: number, frames = RISE_FRAMES): number {
  const u = (progress - LEAD_IN) / (1 - LEAD_IN - HOLD);
  return Math.min(1, Math.max(0, u)) * (frames - 1);
}

/** Inverse of frameAt: where in the track a frame is reached (for the chapter ticks). */
export function progressAt(frame: number, frames = RISE_FRAMES): number {
  return LEAD_IN + (Math.min(frames - 1, Math.max(0, frame)) / (frames - 1)) * (1 - LEAD_IN - HOLD);
}

/** The chapter a (fractional) frame belongs to: the last one that has started. */
export function chapterAt(frame: number): number {
  let i = 0;
  for (let k = 0; k < RISE_CHAPTERS.length; k++) if (frame + 0.35 >= RISE_CHAPTERS[k]!.frame) i = k;
  return i;
}

/**
 * Download order: every chapter's opening still first (so a fast scroll always lands on something meaningful),
 * then the gaps filled in coarse-to-fine, so the scrub gets smoother as frames arrive instead of loading top-down.
 */
export function loadOrder(frames = RISE_FRAMES): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (f: number) => {
    if (f >= 0 && f < frames && !seen.has(f)) {
      seen.add(f);
      out.push(f);
    }
  };
  for (const c of RISE_CHAPTERS) add(c.frame);
  add(frames - 1);
  for (let step = 8; step >= 1; step = Math.floor(step / 2)) for (let f = 0; f < frames; f += step) add(f);
  return out;
}
