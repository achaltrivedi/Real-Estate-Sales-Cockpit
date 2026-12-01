import { Color, Vector3 } from 'three';

/**
 * Time-of-day lighting for the live scene: one function from the clock (hours, 6..22) to every light, sky, fog
 * and glow setting. 18:00 is the golden hour the site was designed and rendered at, and returns exactly the
 * scene's original constants, so nothing changes unless the visitor moves the time slider.
 *
 * The sun sets over the sea (-z). Morning light comes from the city side, noon from high overhead.
 */
import { GOLDEN_HOUR, MAX_HOUR, MIN_HOUR, clampHour } from './clock';

export { GOLDEN_HOUR, MAX_HOUR, MIN_HOUR, clampHour, formatHour } from './clock';

export interface Lighting {
  /** Unit vector towards the sun (also drives the sky shader and the water's sun glint). */
  sunDir: Vector3;
  /** The key light: may differ from the sun once it has set (a faint cool moonlight from higher up). */
  lightDir: Vector3;
  lightColor: string;
  lightIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fog: string;
  exposure: number;
  /** Sky shader (three's Sky). */
  turbidity: number;
  rayleigh: number;
  skyGain: number;
  /** Warm disc in the reflection environment. */
  sunGlow: number;
  sunGlowColor: string;
  waterColor: string;
  waterSunColor: string;
  /** 0 by day, 1 at night: interior, cove, lamp and podium lighting. */
  night: number;
  /** Blend weights of the baked skyline strip: day, golden, night (sum to 1). */
  skyline: [number, number, number];
}

interface Key {
  h: number;
  elev: number; // degrees
  az: number; // degrees, relative to the golden-hour sun's bearing (positive = towards the city side)
  light: string;
  intensity: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  fog: string;
  exposure: number;
  turbidity: number;
  rayleigh: number;
  gain: number;
  glow: number;
  glowColor: string;
  water: string;
  waterSun: string;
  night: number;
  skyline: [number, number, number];
}

/** The golden-hour sun used by the original scene (Waterfront.tsx). */
const GOLDEN_DIR = new Vector3(-0.34, 0.14, -0.93).normalize();
const GOLDEN_ELEV = (Math.asin(GOLDEN_DIR.y) * 180) / Math.PI;
const GOLDEN_AZ = Math.atan2(GOLDEN_DIR.x, GOLDEN_DIR.z);

const KEYS: Key[] = [
  { h: 6.5, elev: 4, az: 165, light: '#FFB98E', intensity: 1.7, hemiSky: '#A9B8CB', hemiGround: '#8F7E6C', hemi: 0.45, fog: '#C9C6C8', exposure: 0.92, turbidity: 6, rayleigh: 2.4, gain: 0.5, glow: 4, glowColor: '#FFC9A0', water: '#11475A', waterSun: '#FFD2AE', night: 0.25, skyline: [0.6, 0.4, 0] },
  { h: 9, elev: 32, az: 125, light: '#FFEBD2', intensity: 2.9, hemiSky: '#CCDDEE', hemiGround: '#B5A38B', hemi: 0.62, fog: '#C8D3DB', exposure: 0.86, turbidity: 3.5, rayleigh: 1.6, gain: 0.42, glow: 2.5, glowColor: '#FFF1DC', water: '#0D5866', waterSun: '#FFF3E2', night: 0, skyline: [1, 0, 0] },
  { h: 12.5, elev: 63, az: 80, light: '#FFF6EA', intensity: 3.1, hemiSky: '#D3E3F2', hemiGround: '#BCAA92', hemi: 0.68, fog: '#CAD5DD', exposure: 0.82, turbidity: 3, rayleigh: 1.4, gain: 0.4, glow: 2, glowColor: '#FFF6EA', water: '#0C5E6B', waterSun: '#FFFFFF', night: 0, skyline: [1, 0, 0] },
  { h: 15.5, elev: 38, az: 38, light: '#FFE7C8', intensity: 3.0, hemiSky: '#CFDCE8', hemiGround: '#BBA68B', hemi: 0.6, fog: '#C9D1D7', exposure: 0.88, turbidity: 4, rayleigh: 1.8, gain: 0.46, glow: 3, glowColor: '#FFE9CC', water: '#0D5361', waterSun: '#FFF0DA', night: 0, skyline: [0.85, 0.15, 0] },
  { h: GOLDEN_HOUR, elev: GOLDEN_ELEV, az: 0, light: '#FFC994', intensity: 2.8, hemiSky: '#C9D3DE', hemiGround: '#B79E84', hemi: 0.5, fog: '#C9CED1', exposure: 0.95, turbidity: 5, rayleigh: 2.2, gain: 0.52, glow: 6, glowColor: '#FFD7A8', water: '#0E4653', waterSun: '#FFD7A8', night: 0, skyline: [0, 1, 0] },
  { h: 19, elev: -1.5, az: -6, light: '#FF9F74', intensity: 0.7, hemiSky: '#8E95B0', hemiGround: '#5B5054', hemi: 0.4, fog: '#8F8E9B', exposure: 1.0, turbidity: 7, rayleigh: 3, gain: 0.62, glow: 3, glowColor: '#FF9F74', water: '#123947', waterSun: '#FF9F74', night: 0.65, skyline: [0, 0.45, 0.55] },
  { h: 20.25, elev: -9, az: -14, light: '#9DB2D6', intensity: 0.32, hemiSky: '#38445E', hemiGround: '#1B1D26', hemi: 0.42, fog: '#283041', exposure: 1.05, turbidity: 8, rayleigh: 3, gain: 0.9, glow: 0, glowColor: '#9DB2D6', water: '#0A2430', waterSun: '#3A4660', night: 1, skyline: [0, 0, 1] },
  { h: MAX_HOUR, elev: -16, az: -20, light: '#9DB2D6', intensity: 0.3, hemiSky: '#2C364C', hemiGround: '#16181F', hemi: 0.4, fog: '#1F2636', exposure: 1.05, turbidity: 8, rayleigh: 3, gain: 0.9, glow: 0, glowColor: '#9DB2D6', water: '#08202B', waterSun: '#2E3A52', night: 1, skyline: [0, 0, 1] },
];

const ca = new Color();
const cb = new Color();
function mixHex(a: string, b: string, k: number): string {
  return `#${ca.set(a).lerp(cb.set(b), k).getHexString()}`;
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

function dir(elevDeg: number, azDeg: number): Vector3 {
  const e = (elevDeg * Math.PI) / 180;
  const a = GOLDEN_AZ + (azDeg * Math.PI) / 180;
  return new Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).normalize();
}

/** Lighting at a given time (hours). Pure: unit-tested without WebGL. */
export function lighting(hour: number = GOLDEN_HOUR): Lighting {
  const h = clampHour(hour);
  let i = KEYS.findIndex((k) => k.h >= h);
  if (i <= 0) i = 1;
  const a = KEYS[i - 1]!;
  const b = KEYS[i]!;
  const t = b.h === a.h ? 0 : (h - a.h) / (b.h - a.h);
  const k = t * t * (3 - 2 * t);
  const elev = mix(a.elev, b.elev, k);
  const az = mix(a.az, b.az, k);
  const sunDir = h === GOLDEN_HOUR ? GOLDEN_DIR.clone() : dir(elev, az);
  // After sunset the key light becomes a soft moonlight from high up (no shadows thrown across the whole site).
  const lightDir = elev >= 3 ? sunDir.clone() : dir(Math.max(elev, 3) + Math.max(0, 3 - elev) * 2.2, az);
  return {
    sunDir,
    lightDir,
    lightColor: mixHex(a.light, b.light, k),
    lightIntensity: mix(a.intensity, b.intensity, k),
    hemiSky: mixHex(a.hemiSky, b.hemiSky, k),
    hemiGround: mixHex(a.hemiGround, b.hemiGround, k),
    hemiIntensity: mix(a.hemi, b.hemi, k),
    fog: mixHex(a.fog, b.fog, k),
    exposure: mix(a.exposure, b.exposure, k),
    turbidity: mix(a.turbidity, b.turbidity, k),
    rayleigh: mix(a.rayleigh, b.rayleigh, k),
    skyGain: mix(a.gain, b.gain, k),
    sunGlow: mix(a.glow, b.glow, k),
    sunGlowColor: mixHex(a.glowColor, b.glowColor, k),
    waterColor: mixHex(a.water, b.water, k),
    waterSunColor: mixHex(a.waterSun, b.waterSun, k),
    night: mix(a.night, b.night, k),
    skyline: [mix(a.skyline[0], b.skyline[0], k), mix(a.skyline[1], b.skyline[1], k), mix(a.skyline[2], b.skyline[2], k)],
  };
}
