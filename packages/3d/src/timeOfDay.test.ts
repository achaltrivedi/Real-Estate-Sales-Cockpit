import { describe, expect, it } from 'vitest';
import { GOLDEN_HOUR, MAX_HOUR, MIN_HOUR, lighting } from './timeOfDay';

describe('time of day', () => {
  it('reproduces the original golden-hour scene at 18:00', () => {
    const l = lighting(GOLDEN_HOUR);
    expect(l.sunDir.toArray().map((v) => +v.toFixed(3))).toEqual([-0.34, 0.14, -0.93].map((v) => +(v / Math.hypot(0.34, 0.14, 0.93)).toFixed(3)));
    expect(l.lightColor).toBe('#ffc994');
    expect(l.lightIntensity).toBe(2.8);
    expect(l.fog).toBe('#c9ced1');
    expect(l.exposure).toBe(0.95);
    expect(l.night).toBe(0);
    expect(l.skyline).toEqual([0, 1, 0]);
  });

  it('puts the sun high at noon and below the horizon at night', () => {
    expect(lighting(12.5).sunDir.y).toBeGreaterThan(0.85);
    expect(lighting(21).sunDir.y).toBeLessThan(0);
    expect(lighting(21).night).toBe(1);
    // the key light never comes from below the ground
    for (let h = MIN_HOUR; h <= MAX_HOUR; h += 0.25) expect(lighting(h).lightDir.y).toBeGreaterThan(0.05);
  });

  it('keeps the skyline weights normalised and clamps out-of-range times', () => {
    for (let h = MIN_HOUR; h <= MAX_HOUR; h += 0.5) {
      const [a, b, c] = lighting(h).skyline;
      expect(a + b + c).toBeCloseTo(1, 5);
    }
    expect(lighting(3)).toEqual(lighting(MIN_HOUR));
    expect(lighting(30)).toEqual(lighting(MAX_HOUR));
  });
});
