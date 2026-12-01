import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RISE_CHAPTERS, RISE_FRAMES, chapterAt, frameAt, loadOrder, progressAt, riseFile } from './rise';

describe('rise sequence', () => {
  it('maps scroll to frames with a hold at both ends', () => {
    expect(frameAt(0)).toBe(0);
    expect(frameAt(0.02)).toBe(0);
    expect(frameAt(1)).toBe(RISE_FRAMES - 1);
    expect(frameAt(0.95)).toBe(RISE_FRAMES - 1);
    const mid = frameAt(0.5);
    expect(mid).toBeGreaterThan(10);
    expect(mid).toBeLessThan(RISE_FRAMES - 10);
  });

  it('progressAt inverts frameAt', () => {
    for (const f of [0, 4, 12.5, 26, 37]) expect(frameAt(progressAt(f))).toBeCloseTo(f, 6);
  });

  it('finds the chapter for a frame', () => {
    expect(RISE_CHAPTERS[chapterAt(0)]!.id).toBe('ground');
    expect(RISE_CHAPTERS[chapterAt(3.9)]!.id).toBe('frame');
    expect(RISE_CHAPTERS[chapterAt(20)]!.id).toBe('facade');
    expect(RISE_CHAPTERS[chapterAt(37)]!.id).toBe('night');
  });

  it('loads every frame exactly once, chapters first', () => {
    const order = loadOrder();
    expect(order).toHaveLength(RISE_FRAMES);
    expect(new Set(order).size).toBe(RISE_FRAMES);
    expect(order.slice(0, RISE_CHAPTERS.length)).toEqual(RISE_CHAPTERS.map((c) => c.frame));
  });

  it('names files like rise.py', () => {
    expect(riseFile(7)).toBe('rise-07.webp');
    expect(riseFile(37)).toBe('rise-37.webp');
  });

  // The renders are optional in a fresh checkout; when they exist they must agree with this module.
  const manifestPath = join(__dirname, '../../../public/rise/manifest.json');
  it.skipIf(!existsSync(manifestPath))('matches the rendered manifest', () => {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as { frames: number; files: string[]; chapters: { id: string; frame: number }[] };
    expect(m.frames).toBe(RISE_FRAMES);
    expect(m.files).toEqual(Array.from({ length: RISE_FRAMES }, (_, i) => riseFile(i)));
    expect(m.chapters).toEqual(RISE_CHAPTERS.map((c) => ({ id: c.id, frame: c.frame })));
  });
});
