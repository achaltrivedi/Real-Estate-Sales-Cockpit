import { describe, expect, it } from 'vitest';
import { CITY_RADIUS, cityLayout, FACADES, KEEP_CLEAR } from './cityLayout';

describe('cityLayout', () => {
  const city = cityLayout();

  it('is the same city every time', () => {
    expect(cityLayout()).toEqual(city);
  });

  it('is dense near the site and has a downtown', () => {
    expect(city.blocks.length).toBeGreaterThan(4000);
    expect(city.trees.length).toBeGreaterThan(500);
    expect(city.towers).toHaveLength(70);
    // blocks right behind the park strip, not only far out
    expect(city.blocks.some(([x, z]) => Math.abs(x) < 60 && z < 40)).toBe(true);
  });

  it('leaves the water, the site, the avenue, the park and the lawns clear', () => {
    for (const [x, z, hx, hz] of city.blocks) {
      const y = -z; // back to the Blender ground plane the rules are written in
      for (const [x0, x1, y0, y1] of KEEP_CLEAR) {
        expect(x + hx > x0 && x - hx < x1 && y + hz > y0 && y - hz < y1, `block at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
      }
    }
    for (const [x, z] of city.trees) {
      expect(KEEP_CLEAR.some(([x0, x1, y0, y1]) => x > x0 && x < x1 && -z > y0 && -z < y1)).toBe(false);
    }
  });

  it('stays inside the skyline ring, on the city side', () => {
    for (const [x, z, , , h, f] of city.blocks) {
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(CITY_RADIUS);
      expect(z).toBeGreaterThan(-8.5);
      expect(h).toBeGreaterThan(0.7);
      expect(f).toBeLessThan(FACADES.length);
    }
    for (const [x, z, , , h] of city.towers) {
      expect(z).toBeGreaterThan(0);
      expect(Math.hypot(x, z)).toBeLessThan(CITY_RADIUS);
      expect(h).toBeGreaterThanOrEqual(14);
    }
  });
});
