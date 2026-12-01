import { describe, expect, it } from 'vitest';
import { clamp01, easeOutExpo, parallaxOffset, pinProgress, readProgress, ringChars, splitWords } from './motion-math';

describe('motion math', () => {
  it('clamps and eases', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(easeOutExpo(0)).toBe(0);
    expect(easeOutExpo(1)).toBe(1);
    expect(easeOutExpo(0.5)).toBeGreaterThan(0.9);
  });

  it('splits words on any whitespace', () => {
    expect(splitWords('  Two  sculpted\ntowers ')).toEqual(['Two', 'sculpted', 'towers']);
    expect(splitWords('برجان منحوتان')).toEqual(['برجان', 'منحوتان']);
  });

  it('reads 0 below the fold and 1 once the block is past the reading line', () => {
    expect(readProgress(1000, 300, 900)).toBe(0);
    expect(readProgress(-400, 300, 900)).toBe(1);
    const mid = readProgress(400, 300, 900);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  it('parallax is zero at the centre, opposite to the offset and capped', () => {
    expect(parallaxOffset(300, 300, 900, 0.1)).toBeCloseTo(0);
    expect(parallaxOffset(500, 300, 900, 0.1)).toBeLessThan(0);
    expect(parallaxOffset(5000, 300, 900, 0.5)).toBeCloseTo(-21);
    expect(parallaxOffset(-5000, 300, 900, 0.5)).toBeCloseTo(21);
  });

  it('pin progress spans the extra scroll length', () => {
    expect(pinProgress(100, 3000, 900)).toBe(0);
    expect(pinProgress(-1050, 3000, 900)).toBeCloseTo(0.5);
    expect(pinProgress(-5000, 3000, 900)).toBe(1);
  });

  it('repeats the ring phrase whole', () => {
    const c = ringChars('AB · ', 12);
    expect(c.length).toBe(15);
    expect(c.join('')).toBe('AB · AB · AB · ');
  });
});
