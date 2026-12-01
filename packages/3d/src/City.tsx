'use client';

import { useEffect, useMemo } from 'react';
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cityLayout, FACADES } from './cityLayout';

/**
 * The neighbourhood around the site, as in the "Watch it rise" renders (layout in cityLayout.ts): facades,
 * window rows, roofs and glass shaded like rise.py / cinematic.py. Three instanced draws in all; windows light up
 * at night.
 */

const HASH = /* glsl */ `
float gscHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
`;

/**
 * A standard material whose fragment knows its world position and the instance it belongs to (for per-building
 * colour and per-window lights), plus a `night` uniform for the lit windows.
 */
function cityMaterial(opts: ConstructorParameters<typeof MeshStandardMaterial>[0], fragment: string, key: string) {
  const m = new MeshStandardMaterial(opts);
  const night = { value: 0 };
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.gscNight = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vGscW;\nvarying vec2 vGscSeed;\nvarying float vGscNy;\n${HASH}`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gscW = vec4(transformed, 1.0);
        vec3 gscId = vec3(0.0);
        #ifdef USE_INSTANCING
          gscW = instanceMatrix * gscW;
          gscId = instanceMatrix[3].xyz;
        #endif
        // two random numbers per building, worked out per vertex: hashing the position per pixel flipped
        // across triangle edges
        vGscSeed = vec2(gscHash(gscId * 0.031), gscHash(gscId * 0.017 + 3.1));
        vGscW = (modelMatrix * gscW).xyz;
        vGscNy = normal.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vGscW;\nvarying vec2 vGscSeed;\nvarying float vGscNy;\nuniform float gscNight;\n${HASH}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${fragment}`);
  };
  m.customProgramCacheKey = () => key;
  return { material: m, night };
}

/**
 * Low-rise blocks (rise.py shade_district): the instance colour is the facade; darker window rows on each 1-unit
 * storey in ~0.7-unit bays; a paler roof; a touch of ground occlusion; a fifth of the windows lit at night.
 */
const DISTRICT_FRAGMENT = /* glsl */ `
  float gscZf = fract(vGscW.y);
  float gscU = (vGscW.x - vGscW.z) / 0.7;
  float gscBay = fract(gscU);
  float gscRoof = step(0.5, vGscNy);
  float gscWin = step(0.36, gscZf) * step(gscZf, 0.7) * step(gscBay, 0.62) * (1.0 - gscRoof) * step(0.2, vGscW.y);
  // far off, where a storey is under ~2 px, settle on the rows' average instead of shimmering moire
  float gscFar = smoothstep(0.25, 0.6, max(fwidth(vGscW.y), fwidth(gscU)));
  float gscWinA = mix(gscWin, 0.21 * (1.0 - gscRoof), gscFar);
  vec3 gscRoofCol = mix(vec3(0.58, 0.5, 0.41), vec3(0.76, 0.68, 0.57), vGscSeed.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, gscRoofCol, gscRoof);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.042, 0.054, 0.066), gscWinA * 0.8);
  diffuseColor.rgb *= mix(0.7, 1.0, smoothstep(-0.1, 1.4, vGscW.y)) * (0.92 + 0.16 * vGscSeed.y);
  roughnessFactor = 0.62 - 0.45 * gscWinA;
  float gscLit = mix(step(0.8, gscHash(vec3(floor(vGscW.y), floor(gscU), vGscSeed.x * 97.0))) * gscWin, 0.2 * gscWinA, gscFar);
  totalEmissiveRadiance += vec3(1.0, 0.62, 0.3) * gscLit * gscNight * 1.6;
`;

/**
 * Downtown glass (cinematic.py shade_city): a tint per tower, glossy glass with a pale spandrel at each 0.8-unit
 * floor, lit windows at night.
 */
const TOWER_FRAGMENT = /* glsl */ `
  float gscV = vGscW.y / 0.8;
  float gscWall = 1.0 - step(0.5, vGscNy);
  float gscBand = step(0.8, fract(gscV)) * gscWall;
  float gscFar = smoothstep(0.4, 0.9, fwidth(gscV));
  gscBand = mix(gscBand, 0.2 * gscWall, gscFar);
  float gscT = vGscSeed.x;
  // cinematic.py's tints (#2F3D49, #3F5258, #55616A, #6B6457), a little lifted for the live scene's lighting
  vec3 gscTint = gscT < 0.45 ? vec3(0.028, 0.047, 0.067) : gscT < 0.75 ? vec3(0.05, 0.085, 0.098) : gscT < 0.9 ? vec3(0.09, 0.12, 0.14) : vec3(0.147, 0.133, 0.095);
  diffuseColor.rgb = mix(gscTint * 1.5, vec3(0.4, 0.42, 0.4), gscBand);
  roughnessFactor = mix(0.12, 0.6, gscBand);
  metalnessFactor = mix(0.55, 0.0, gscBand);
  float gscCol = floor((vGscW.x - vGscW.z) / 0.55);
  float gscLit = mix(step(0.76, gscHash(vec3(floor(gscV), gscCol, gscT * 97.0))) * (1.0 - gscBand), 0.14 * (0.4 + gscHash(vec3(floor(gscV * 0.25), gscT * 31.0, 5.0))), gscFar) * gscWall;
  totalEmissiveRadiance += vec3(1.0, 0.6, 0.3) * gscLit * gscNight * 1.4;
`;

/** A rounded-square prism of half-size 1, base at 0, height 1, the top ring scaled by `top`: one downtown tower. */
function towerGeometry(top = 0.93): BufferGeometry {
  const ring: [number, number][] = [];
  const rr = 0.3;
  const corners: [number, number, number][] = [
    [1 - rr, -1 + rr, -90],
    [1 - rr, 1 - rr, 0],
    [-1 + rr, 1 - rr, 90],
    [-1 + rr, -1 + rr, 180],
  ];
  for (const [ox, oy, start] of corners) {
    for (let i = 0; i <= 3; i++) {
      const a = ((start + 30 * i) * Math.PI) / 180;
      ring.push([ox + rr * Math.cos(a), oy + rr * Math.sin(a)]);
    }
  }
  const pos: number[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % n]!;
    // walls (two triangles), outward-facing with the ring running CCW seen from above (+y)
    pos.push(ax, 0, az, ax * top, 1, az * top, bx, 0, bz);
    pos.push(bx, 0, bz, ax * top, 1, az * top, bx * top, 1, bz * top);
    // roof fan
    pos.push(0, 1, 0, bx * top, 1, bz * top, ax * top, 1, az * top);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Render layer of the city. The lagoon's mirror camera only draws layer 0 and the city sits on the land behind
 * the towers, where its reflection would fall on land, never on water: keeping it out of that pass saves
 * ~325k triangles a frame. The view camera enables this layer (TowerScene).
 */
export const CITY_LAYER = 1;

function instanced(geometry: BufferGeometry, material: MeshStandardMaterial, matrices: Matrix4[], colors?: Color[]) {
  const mesh = new InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  colors?.forEach((c, i) => mesh.setColorAt(i, c));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.raycast = () => undefined;
  mesh.layers.set(CITY_LAYER);
  return mesh;
}

export function City({ night = 0, shadows = false }: { night?: number; shadows?: boolean }) {
  const built = useMemo(() => {
    const layout = cityLayout();
    const m = new Matrix4();

    // blocks: a unit box standing on the ground
    const box = new BoxGeometry(2, 1, 2);
    box.translate(0, 0.5, 0);
    const district = cityMaterial({ color: '#FFFFFF', roughness: 0.62 }, DISTRICT_FRAGMENT, 'gsc-city-district');
    const facades = FACADES.map(([hex]) => new Color(hex));
    const blocks = instanced(
      box,
      district.material,
      layout.blocks.map(([x, z, hx, hz, h]) => m.clone().makeScale(hx, h + 0.1, hz).setPosition(x, -0.1, z)),
      layout.blocks.map(([, , , , , f]) => facades[f]!),
    );
    blocks.receiveShadow = shadows;

    const leaf = mergeVertices(new IcosahedronGeometry(1, 0).deleteAttribute('normal').deleteAttribute('uv'));
    leaf.computeVertexNormals();
    const leafMat = new MeshStandardMaterial({ color: '#4E7337', roughness: 0.9, flatShading: true });
    const trees = instanced(
      leaf,
      leafMat,
      layout.trees.map(([x, z, r]) => m.clone().makeScale(r, r * 1.05, r).setPosition(x, r * 0.9, z)),
    );

    const glass = cityMaterial({ color: '#FFFFFF', roughness: 0.12, metalness: 0.55, envMapIntensity: 1.1 }, TOWER_FRAGMENT, 'gsc-city-towers');
    const towers = instanced(
      towerGeometry(),
      glass.material,
      layout.towers.map(([x, z, hx, hz, h]) => m.clone().makeScale(hx, h + 0.1, hz).setPosition(x, -0.1, z)),
    );
    return { blocks, trees, towers, nights: [district.night, glass.night] };
  }, [shadows]);

  useEffect(() => {
    for (const u of built.nights) u.value = night;
  }, [built, night]);

  useEffect(
    () => () => {
      for (const mesh of [built.blocks, built.trees, built.towers]) {
        mesh.geometry.dispose();
        (mesh.material as MeshStandardMaterial).dispose();
        mesh.dispose();
      }
    },
    [built],
  );

  return (
    <>
      <primitive object={built.blocks} />
      <primitive object={built.trees} />
      <primitive object={built.towers} />
    </>
  );
}
