'use client';

import { useLoader } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, type Texture, TextureLoader, Vector3 } from 'three';

/**
 * The distant downtown behind the site: one panoramic strip baked in Cycles by assets/models/source/skyline.py
 * (same glass-tower look and golden-hour haze as the hero renders), wrapped on a ring standing on the ground.
 * Replaces ~140 flat-shaded context boxes with a single texture and a single draw call.
 */
export const SKYLINE_URL = '/textures/skyline.webp';
/** The same strip baked at ~2 pm and ~8 pm (skyline.py --tod day|night), blended in by the time slider. */
export const SKYLINE_DAY_URL = '/textures/skyline-day.webp';
export const SKYLINE_NIGHT_URL = '/textures/skyline-night.webp';

/** Keep in sync with LON / LAT / EYE in skyline.py. */
const LON = 80; // degrees either side of +Z (the city side)
const LAT: [number, number] = [-0.6, 14.4];
const EYE = 0.5;
/** Inside the land (which reaches ~400 out) and the fog's far distance. */
const RADIUS = 380;

function stripGeometry(): BufferGeometry {
  const cols = 96;
  const rows = 6;
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= cols; i++) {
    const u = i / cols;
    // Image left is +X (seen from the site, looking towards +Z), right is -X.
    const theta = ((LON * (1 - 2 * u)) * Math.PI) / 180;
    // Fade out over the outer ~15 degrees each side, so the strip never ends in a hard vertical cut.
    const edge = Math.min(u, 1 - u) / (15 / (2 * LON));
    const fade = edge >= 1 ? 1 : edge * edge * (3 - 2 * edge);
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const lat = ((LAT[0] + (LAT[1] - LAT[0]) * v) * Math.PI) / 180; // equirectangular: linear in latitude
      pos.push(RADIUS * Math.sin(theta), EYE + RADIUS * Math.tan(lat), RADIUS * Math.cos(theta));
      uv.push(u, v);
      color.push(1, 1, 1, fade);
    }
  }
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j;
      const b = a + rows + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(color, 4));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** Loads a texture only once it is wanted; null until then (or if it fails), never suspends. */
function useOptionalTexture(url: string, wanted: boolean): Texture | null {
  const [tex, setTex] = useState<Texture | null>(null);
  useEffect(() => {
    if (!wanted || tex) return;
    let live = true;
    new TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = SRGBColorSpace;
        t.anisotropy = 4;
        if (live) setTex(t);
        else t.dispose();
      },
      undefined,
      () => undefined, // not baked yet / offline: the golden strip stands in
    );
    return () => {
      live = false;
    };
  }, [url, wanted, tex]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

/** weights = [day, golden, night]; defaults to the golden strip alone. */
export function Skyline({ url = SKYLINE_URL, weights = [0, 1, 0] }: { url?: string; weights?: [number, number, number] }) {
  const map = useLoader(TextureLoader, url);
  const day = useOptionalTexture(SKYLINE_DAY_URL, weights[0] > 0.001);
  const night = useOptionalTexture(SKYLINE_NIGHT_URL, weights[2] > 0.001);
  const { geometry, material } = useMemo(() => {
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    return {
      geometry: stripGeometry(),
      material: new MeshBasicMaterial({
        map,
        transparent: true,
        vertexColors: true, // rgba: only the alpha is used, for the edge fade
        depthWrite: false,
        side: DoubleSide,
        fog: false, // the haze is baked in, layer by layer
        toneMapped: false, // already graded (AgX) like the hero renders
      }),
    };
  }, [map]);
  // Blend three bakes of the same strip in one draw: golden (map) plus day / night when the slider asks for them.
  const blend = useMemo(() => ({ dayMap: { value: map }, nightMap: { value: map }, w: { value: new Vector3(0, 1, 0) }, shade: { value: new Vector3(1, 1, 1) } }), [map]);
  useEffect(() => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, blend);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D dayMap;\nuniform sampler2D nightMap;\nuniform vec3 w;\nuniform vec3 shade;')
        .replace(
          '#include <map_fragment>',
          `vec4 sampledDiffuseColor = texture2D( map, vMapUv ) * w.y + texture2D( dayMap, vMapUv ) * w.x + texture2D( nightMap, vMapUv ) * w.z;
          diffuseColor *= sampledDiffuseColor;
          diffuseColor.rgb *= shade;`,
        );
    };
    material.customProgramCacheKey = () => 'gsc-skyline-blend';
    material.needsUpdate = true;
  }, [material, blend]);
  useEffect(() => {
    // A bake that hasn't arrived yet hands its share to the golden strip.
    const d = day ? weights[0] : 0;
    const n = night ? weights[2] : 0;
    blend.dayMap.value = day ?? map;
    blend.nightMap.value = night ?? map;
    blend.w.value.set(d, 1 - d - n, n);
    // Until the night bake exists, dusk the golden strip down to a dim blue silhouette instead.
    const k = night ? 0 : Math.sqrt(weights[2]);
    blend.shade.value.set(1 - 0.86 * k, 1 - 0.83 * k, 1 - 0.74 * k);
  }, [blend, map, day, night, weights]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return (
    <>
      <LandBeyond />
      <mesh geometry={geometry} material={material} renderOrder={-1} raycast={() => null} />
    </>
  );
}

/**
 * The GLB's land stops ~400 out; past it the lagoon plane showed through as a dark seam under the skyline.
 * Carry the same ground on to the horizon so the fog melts it into the haze. Rectangles are [x0, x1, z0, z1]
 * around the GLB's land box (x +/-400, z -11.5..400), so nothing overlaps or z-fights.
 */
const LAND_BEYOND: [number, number, number, number][] = [
  [-2000, 2000, 399.5, 2000],
  [399.5, 2000, -11.5, 399.5],
  [-2000, -399.5, -11.5, 399.5],
];
const GROUND_COLOR = '#D6C3A0'; // the GLB's "Ground" material (linear 0.67, 0.55, 0.35) in sRGB

function LandBeyond() {
  const geometry = useMemo(() => {
    const pos: number[] = [];
    const index: number[] = [];
    for (const [x0, x1, z0, z1] of LAND_BEYOND) {
      const i = pos.length / 3;
      pos.push(x0, -0.1, z0, x1, -0.1, z0, x1, -0.1, z1, x0, -0.1, z1);
      index.push(i, i + 2, i + 1, i, i + 3, i + 2);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(LAND_BEYOND.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  }, []);
  const material = useMemo(() => new MeshStandardMaterial({ color: GROUND_COLOR, roughness: 0.95 }), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return <mesh geometry={geometry} material={material} raycast={() => null} />;
}
