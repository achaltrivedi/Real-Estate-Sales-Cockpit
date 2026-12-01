/**
 * Where the live scene's city stands (drawn by City.tsx): the layout of build_district in
 * assets/models/source/rise.py, the "Watch it rise" renders, with the same seeded generator and rules: dense
 * low/mid-rise blocks with street trees right up to the avenue, and a cluster of glass towers further out on the
 * city side.
 *
 * Coordinates: the script works in Blender (x, y, z-up) and so do the rules below; the layout it returns is in
 * three.js (x, z-up -> y, -y -> z).
 */

/** Park-Miller, as build_tower.Rng. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export type Rect = [x0: number, x1: number, y0: number, y1: number];

/**
 * Ground the city must leave alone (Blender coordinates): the water and quay, the site with its plaza and palms,
 * the avenue, and the park strip and lawns the GLB plants either side (build_tower.build_site).
 */
export const KEEP_CLEAR: Rect[] = [
  [-1e4, 1e4, 7.5, 1e4], // promenade, quay and lagoon
  [-31, 31, -19.5, 1e4], // the site
  [-1e4, 1e4, -19.4, -13.6], // the avenue behind it
  [-83.5, 83.5, -27.2, -19.4], // park strip with shade trees
  [30, 58, -10.5, 7.5], // lawns either side of the plaza
  [-58, -30, -10.5, 7.5],
];

export function clear(x: number, y: number, hx: number, hy: number): boolean {
  return !KEEP_CLEAR.some(([x0, x1, y0, y1]) => x + hx > x0 && x - hx < x1 && y + hy > y0 && y - hy < y1);
}

/** Facade colours of rise.py's district ramp, with the share of the ramp each one takes. */
export const FACADES: [string, number][] = [
  ['#E6DCCB', 0.25],
  ['#D8C7AA', 0.25],
  ['#EDE7DC', 0.2],
  ['#A9A49C', 0.15],
  ['#CDB596', 0.15],
];

export interface CityLayout {
  /** [x, z, half width, half depth, height, facade index], in three.js coordinates. */
  blocks: [number, number, number, number, number, number][];
  /** [x, z, radius] */
  trees: [number, number, number][];
  /** [x, z, half width, half depth, height] */
  towers: [number, number, number, number, number][];
}

/** Just inside the skyline strip's ring. */
export const CITY_RADIUS = 372;

export function cityLayout(): CityLayout {
  const r = rng(4242);
  const blocks: CityLayout['blocks'] = [];
  const trees: CityLayout['trees'] = [];
  const towers: CityLayout['towers'] = [];
  // rise.py stops the blocks 250 out; here they carry on to the baked skyline strip (Skyline.tsx, 380 out) so
  // the city runs unbroken into the haze instead of ending at a band of empty land.
  for (let bx = -CITY_RADIUS; bx <= CITY_RADIUS; bx += 12) {
    for (let by = -CITY_RADIUS; by <= 8; by += 10) {
      for (let i = 0; i < 4; i++) {
        const x = bx + (r() - 0.5) * 8.5;
        const y = by + (r() - 0.5) * 6.5;
        if (Math.hypot(x, y) > CITY_RADIUS || y > 8.5) continue;
        const far = Math.min(1, Math.max(0, (-y - 20) / 200));
        const w = 1.6 + r() * 2.4;
        const d = 1.6 + r() * 2.0;
        let h = 0.8 + r() * (1.6 + 3.5 * far);
        if (r() < 0.08 + 0.12 * far) h += 4.0 * r();
        if (!clear(x, y, w, d)) continue;
        let pick = r();
        let f = 0;
        while (f < FACADES.length - 1 && pick > FACADES[f]![1]) pick -= FACADES[f++]![1];
        blocks.push([x, -y, w, d, h, f]);
      }
      for (let i = 0; i < 3; i++) {
        // street trees along the block edge
        const x = bx + 6 + (r() - 0.5) * 1.0;
        const y = by + (r() - 0.5) * 9;
        if (Math.hypot(x, y) < 200 && clear(x, y, 0.8, 0.8)) trees.push([x, -y, 0.45 + r() * 0.35]);
      }
    }
  }
  // downtown: the tall glass cluster beyond, left of centre as in the hero renders
  for (let i = 0; i < 70; i++) {
    const bearing = ((18 + (r() + r() - 1) * 34) * Math.PI) / 180;
    // nearer than rise.py's 240..460, where the live scene's fog would wash it out
    const dist = 190 + r() * 170;
    const w = 2.5 + r() * 3.0;
    const h = 14 + r() * 30 + 18 * r() * (dist > 280 ? 1 : 0);
    const d = w * (0.8 + 0.4 * r());
    towers.push([dist * Math.sin(bearing), dist * Math.cos(bearing), w, d, h]);
  }
  return { blocks, trees, towers };
}
