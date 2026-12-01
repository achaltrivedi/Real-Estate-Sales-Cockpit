'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, ShaderMaterial } from 'three';
import { BUILDING_OFFSET, FLOOR_H } from './layout';

/*
 * Keep in sync with build_tower.py: the glass line (CORE_HALF, GLASS_R) and the balcony slab outline, whose
 * half-widths undulate floor by floor.
 */
const PODIUM_TOP = 2;
const SLAB_T = 0.14;
const CORE_HALF = 3.8;
const GLASS_R = 1.5;
const PHASE: Record<string, number> = { T1: 0, T2: 1.3 };

/** Closed rounded rectangle around (cx, 0) in the x/z plane, evenly spaced by arc length: [x, z, u (0..1)]. */
function outline(cx: number, hx: number, hz: number, r: number, n: number): [number, number, number][] {
  const pts: [number, number][] = [];
  const seg = 10;
  const corners: [number, number, number][] = [
    [cx + hx - r, hz - r, 0],
    [cx - hx + r, hz - r, 0.5 * Math.PI],
    [cx - hx + r, -hz + r, Math.PI],
    [cx + hx - r, -hz + r, 1.5 * Math.PI],
  ];
  for (const [ccx, ccz, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * 0.5 * Math.PI;
      pts.push([ccx + r * Math.cos(a), ccz + r * Math.sin(a)]);
    }
  }
  const len: number[] = [0];
  for (let i = 1; i <= pts.length; i++) {
    const [ax, az] = pts[i - 1]!;
    const [bx, bz] = pts[i % pts.length]!;
    len.push(len[i - 1]! + Math.hypot(bx - ax, bz - az));
  }
  const total = len[len.length - 1]!;
  const out: [number, number, number][] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * total;
    while (j < pts.length - 1 && len[j + 1]! < s) j++;
    const [ax, az] = pts[j]!;
    const [bx, bz] = pts[(j + 1) % pts.length]!;
    const t = (s - len[j]!) / Math.max(1e-6, len[j + 1]! - len[j]!);
    out.push([ax + (bx - ax) * t, az + (bz - az) * t, k / n]);
  }
  return out;
}

/** The floor's glass band (kind 0) and the bright cove line under the balcony above it (kind 1). */
function glowGeometry(building: string, floor: number): BufferGeometry {
  const cx = BUILDING_OFFSET[building] ?? 0;
  const y0 = PODIUM_TOP + (floor - 3) * FLOOR_H + SLAB_T;
  const y1 = PODIUM_TOP + (floor - 2) * FLOOR_H;
  const wave = Math.sin((floor + 1) * 0.75 + (PHASE[building] ?? 0)); // the slab above this floor
  const pos: number[] = [];
  const uv: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  const ribbon = (pts: [number, number, number][], ya: number, yb: number, k: number) => {
    const base = pos.length / 3;
    for (const [x, z, u] of pts) {
      pos.push(x, ya, z, x, yb, z);
      uv.push(u, 0, u, 1);
      kind.push(k, k);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  };
  ribbon(outline(cx, CORE_HALF + 0.06, CORE_HALF + 0.06, GLASS_R, 160), y0, y1, 0);
  // Under the balcony edge: the slab outline (Blender x/y half-widths -> three x/z), pulled in a touch.
  const hx = CORE_HALF + 0.55 + 0.35 * wave - 0.1;
  const hz = CORE_HALF + 0.55 - 0.35 * wave - 0.1;
  ribbon(outline(cx, hx, hz, 1.3, 200), y1 - 0.06, y1 - 0.004, 1);
  // a soft halo just outside the balcony edge, standing in for bloom
  ribbon(outline(cx, hx + 0.32, hz + 0.32, 1.6, 200), y0 - 0.1, y1 + 0.12, 2);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('kind', new Float32BufferAttribute(kind, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

const VERT = /* glsl */ `
  attribute float kind;
  varying vec2 vUv;
  varying float vKind;
  void main() {
    vUv = uv;
    vKind = kind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uSweep;
  uniform float uTime;
  varying vec2 vUv;
  varying float vKind;
  void main() {
    // a soft wash over the floor's glass, brightest at mid height
    float wash = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.6, vUv.y) * 1.25;
    // a light sweeping round the tower
    float s = fract(vUv.x - uTime * 0.16);
    float d = min(s, 1.0 - s);
    float sweep = exp(-d * d * 900.0) * 1.6 + exp(-d * d * 60.0) * 0.25;
    float mid = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
    float a;
    if (vKind > 1.5) a = mid * mid * (0.32 + uSweep * sweep * 0.5);           // halo
    else if (vKind > 0.5) a = 3.6 + uSweep * sweep * 3.0;                       // cove line
    else a = wash + uSweep * sweep * 1.4 * mid;                                  // glass wash
    a *= uIntensity;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export interface FloorGlowProps {
  building: string;
  floor: number;
  color?: string;
  /** A light travelling round the floor (hover / floor picker); off = a steady glow (selected home). */
  sweep?: boolean;
  intensity?: number;
}

/**
 * Lights up one floor of a tower: a warm wash behind its glass and a bright cove line under the balcony,
 * with an optional light sweeping round. Additive and unlit, so it reads at any time of day.
 */
export function FloorGlow({ building, floor, color = '#FFC878', sweep = true, intensity = 1 }: FloorGlowProps) {
  const geometry = useMemo(() => glowGeometry(building, floor), [building, floor]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uColor: { value: new Color() },
          uIntensity: { value: 0 },
          uSweep: { value: 0 },
          uTime: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
      }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    (material.uniforms.uColor!.value as Color).set(color);
    material.uniforms.uSweep!.value = sweep ? 1 : 0;
  }, [material, color, sweep]);
  // fade in on each new floor, then a slow breathing pulse
  const born = useMemo(() => ({ t: -1, floor }), [floor]);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (born.t < 0) born.t = t;
    const fade = Math.min(1, (t - born.t) / 0.35);
    material.uniforms.uTime!.value = t;
    material.uniforms.uIntensity!.value = intensity * fade * (sweep ? 1 : 0.85 + 0.15 * Math.sin(t * 2.2));
  });
  return <mesh geometry={geometry} material={material} renderOrder={5} raycast={() => null} />;
}
