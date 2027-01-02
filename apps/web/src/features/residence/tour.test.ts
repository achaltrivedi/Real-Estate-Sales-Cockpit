import { describe, expect, it } from 'vitest';
import { planFor } from './floorplans';
import {
  AMENITY_TOURS,
  HD_TOURS,
  RESIDENCE_TOURS,
  TOUR_LIGHTS,
  TOUR_TYPE,
  TOUR_VIEWPOINT,
  type TourType,
  bearing,
  hiresUrl,
  onTourRequest,
  panoUrl,
  panoVariants,
  requestTourDive,
  residenceStops,
  tourBlend,
  tourExits,
  viewpointCode,
} from './tour';

const TYPES = Object.keys(RESIDENCE_TOURS) as TourType[];

describe('residence tour stops', () => {
  for (const type of TYPES) {
    const plan = planFor(type);
    const stops = RESIDENCE_TOURS[type];

    it(`${type}: ids are unique`, () => {
      expect(new Set(stops.map((s) => s.id)).size).toBe(stops.length);
    });

    for (const s of stops) {
      it(`${type}/${s.id} stands in its ${s.label}`, () => {
        const [x, y] = s.at;
        if (s.label === 'balcony' || s.label === 'terrace') {
          expect(plan.outdoor.kind).toBe(s.label);
          expect(x).toBeGreaterThan(0.3);
          expect(x).toBeLessThan(plan.width - 0.3);
          expect(y).toBeGreaterThan(plan.depth + 0.3);
          expect(y).toBeLessThan(plan.depth + plan.outdoor.depth);
          return;
        }
        const room = plan.rooms.find((r) => x > r.x + 0.3 && x < r.x + r.w - 0.3 && y > r.y + 0.3 && y < r.y + r.h - 0.3);
        expect(room, 'inside a room, 30 cm clear of its walls').toBeDefined();
        expect(room!.kind).toBe(s.label);
      });

      it(`${type}/${s.id} is clear of furniture`, () => {
        const [x, y] = s.at;
        const hit = plan.fixtures.find((f) => x > f.x - 0.25 && x < f.x + f.w + 0.25 && y > f.y - 0.25 && y < f.y + f.h + 0.25);
        expect(hit?.kind).toBeUndefined();
      });
    }
  }

  it('every unit type has a tour whose plan family matches', () => {
    for (const [unitType, tourType] of Object.entries(TOUR_TYPE)) {
      expect(planFor(unitType as keyof typeof TOUR_TYPE).width).toBeCloseTo(planFor(tourType).width);
    }
  });

  it('scales stops onto a unit plan', () => {
    expect(residenceStops('studio', 2)[0]!.at).toEqual([RESIDENCE_TOURS.studio[0]!.at[0] * 2, RESIDENCE_TOURS.studio[0]!.at[1] * 2]);
  });
});

describe('amenity tours', () => {
  for (const [key, tour] of Object.entries(AMENITY_TOURS)) {
    it(`${key}: stops lie inside the footprint`, () => {
      for (const s of tour.stops) {
        expect(s.at[0]).toBeGreaterThan(0);
        expect(s.at[0]).toBeLessThan(tour.size[0]);
        expect(s.at[1]).toBeGreaterThan(0);
        expect(s.at[1]).toBeLessThan(tour.size[1]);
      }
    });
  }
});

describe('helpers', () => {
  it('bearing: 0 towards the view (+y), 90 towards +x', () => {
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(0);
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90);
    expect(Math.abs(bearing([0, 0], [0, -1]))).toBeCloseTo(180);
  });

  it('panorama urls', () => {
    expect(panoUrl('studio', 'living', 2048)).toBe('/tours/studio/living-2048.webp');
  });

  it('lighting variants: midday, golden hour (the original), night', () => {
    expect(panoVariants('2br', 'balcony', 4096)).toEqual([
      '/tours/2br/balcony-day-4096.webp',
      '/tours/2br/balcony-4096.webp',
      '/tours/2br/balcony-night-4096.webp',
    ]);
    expect(panoVariants('2br', 'balcony', 4096)[1]).toBe(panoUrl('2br', 'balcony', 4096));
  });

  it('time of day blends between the renders', () => {
    expect(tourBlend(9)).toBe(0);
    expect(tourBlend(TOUR_LIGHTS[0].hour)).toBe(0);
    expect(tourBlend(18)).toBe(1);
    expect(tourBlend(20.75)).toBe(2);
    expect(tourBlend(23)).toBe(2);
    const dusk = tourBlend(19.375);
    expect(dusk).toBeGreaterThan(1.4);
    expect(dusk).toBeLessThan(1.6);
    for (let h = 11; h < 22; h += 0.25) expect(tourBlend(h + 0.25)).toBeGreaterThanOrEqual(tourBlend(h));
  });

  it('viewpoint codes follow the seed (building-floor-position)', () => {
    expect(viewpointCode('studio')).toBe(`T1-${TOUR_VIEWPOINT.studio.floor}03`);
    expect(viewpointCode('penthouse')).toBe('T1-2404');
    expect(viewpointCode('townhouse')).toBe(viewpointCode('3br'));
  });

  it('a tour request is claimed by a listener, or falls back', () => {
    expect(requestTourDive({ kind: 'amenity', key: 'spa' })).toBe(false);
    const seen: string[] = [];
    const off = onTourRequest((r) => {
      seen.push(r.kind);
      return true;
    });
    expect(requestTourDive({ kind: 'residence', type: 'studio' })).toBe(true);
    off();
    expect(requestTourDive({ kind: 'residence', type: 'studio' })).toBe(false);
    expect(seen).toEqual(['residence']);
  });
});

describe('walking the HD tours', () => {
  for (const [group, links] of Object.entries(HD_TOURS)) {
    const stops = RESIDENCE_TOURS[group as keyof typeof RESIDENCE_TOURS];
    const ids = stops.map((s) => s.id);

    it(`${group}: links name real stops, both ways`, () => {
      expect(Object.keys(links!.walk).sort()).toEqual([...ids].sort());
      for (const [a, to] of Object.entries(links!.walk)) for (const b of to) expect(links!.walk[b], `${b} -> ${a}`).toContain(a);
    });

    it(`${group}: every stop can be reached on foot`, () => {
      const seen = new Set<string>();
      const todo = [ids[0]!];
      while (todo.length) {
        const s = todo.pop()!;
        if (seen.has(s)) continue;
        seen.add(s);
        todo.push(...tourExits(group, stops, s).map((e) => e.stop.id));
      }
      expect([...seen].sort()).toEqual([...ids].sort());
    });

    it(`${group}: every room has one chip`, () => {
      const rooms = stops.filter((s) => !s.via).map((s) => `${s.label}${s.n ?? ''}`);
      expect(new Set(rooms).size).toBe(rooms.length);
      for (const s of stops) expect(rooms).toContain(`${s.label}${s.n ?? ''}`);
    });
  }

  it('simple tours still offer every other stop, without walking', () => {
    const exits = tourExits('2br', RESIDENCE_TOURS['2br'], 'living');
    expect(exits).toHaveLength(RESIDENCE_TOURS['2br'].length - 1);
    expect(exits.some((e) => e.walk)).toBe(false);
  });

  it('8K only for HD tours', () => {
    expect(hiresUrl('/tours/penthouse/living-4096.webp')).toBe('/tours/penthouse/living-8192.webp');
    expect(hiresUrl('/tours/penthouse/living-night-4096.webp')).toBeNull();
    expect(hiresUrl('/tours/penthouse/living-2048.webp')).toBeNull();
    expect(hiresUrl('/tours/2br/living-4096.webp')).toBeNull();
  });
});
