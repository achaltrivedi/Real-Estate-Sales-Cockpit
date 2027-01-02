'use client';

import { Html } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { ClampToEdgeWrapping, LinearFilter, type Mesh, NearestFilter, type PerspectiveCamera, RepeatWrapping, SRGBColorSpace, ShaderMaterial, Texture, TextureLoader, Vector2, Vector3 } from 'three';

/**
 * Equirectangular panorama viewer (the 360° tours).
 *
 * Bearings are degrees in the plan, 0 = straight ahead in the image centre, +90 = a quarter turn to the left
 * (the plan's +x, see the tour data). Drag / swipe to look around, wheel / pinch to zoom, arrow keys too.
 * A new `src` cross-fades in while the camera eases a little forward, like taking a step.
 * A stop can come in several lightings (`variants`, e.g. day / golden hour / night): `blend` mixes between them
 * in place, without the step.
 *
 * With a depth map (`depth`, tours rendered by penthouse.py) the panorama is draped over the room's real shape, so
 * walking moves the camera through it, a ring follows the surface under the cursor, and a click on the floor walks there.
 */
export interface PanoHotspot {
  id: string;
  /** Bearing from the current stop, degrees. */
  bearing: number;
  /** Floor distance in metres (places the marker on the floor). */
  distance: number;
  label: ReactNode;
  /** Another spot in the same room: a small floor ring, its name shown only on hover / focus. */
  quiet?: boolean;
}

export interface PanoViewerProps {
  /** The stop: when it changes the viewer walks to the new panorama. */
  src: string;
  /** The same stop in other lightings, in order (e.g. [day, golden, night]); defaults to [src]. */
  variants?: string[];
  /** Fractional index into `variants`: 1.25 = a quarter of the way from variants[1] to variants[2]. */
  blend?: number;
  /** Where to face when `src` changes (degrees, bearing); the camera turns there during the cross-fade. */
  yaw?: number;
  /** After a walk: the view to settle on while arriving, if not the way you walked. */
  settle?: number;
  hotspots?: PanoHotspot[];
  onHotspot?: (id: string) => void;
  /** Current view direction (degrees, bearing) and horizontal field of view, throttled to visible changes. */
  onView?: (yaw: number, hfov: number) => void;
  /** Fires once the first panorama is on screen. */
  onReady?: () => void;
  /** A panorama failed to load. */
  onError?: (src: string) => void;
  /** Neighbouring panoramas to fetch in the background (HTTP cache only; uploaded when shown). */
  preload?: string[];
  /** Distance map of this stop (metres x 1000 in red * 256 + green). */
  depth?: string;
  /** Smoothed distance map in the same format: the surface the camera moves through when walking. */
  shape?: string;
  /** Plan vector (metres, +x / +y) walked from the previous stop, when the way is clear; null = plain cross-fade. */
  step?: [number, number] | null;
  /** The sharper version of a panorama, fetched once the visitor stands still (only where the GPU can hold it). */
  hires?: (url: string) => string | null;
  eyeHeight?: number;
  reducedMotion?: boolean;
  className?: string;
}

const R = 60;
const DEG = Math.PI / 180;
const cache = new Map<string, Promise<Texture>>();
const loader = new TextureLoader();

function loadPano(url: string, maxAniso: number): Promise<Texture> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((tex) => {
      tex.colorSpace = SRGBColorSpace;
      tex.wrapS = RepeatWrapping;
      tex.anisotropy = Math.min(8, maxAniso);
      return tex;
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
    // Keep GPU memory bounded: the stop on screen (two lightings), the one fading out, and a little slack.
    while (cache.size > 6) {
      const [oldUrl, oldP] = cache.entries().next().value as [string, Promise<Texture>];
      cache.delete(oldUrl);
      oldP.then((t) => setTimeout(() => t.dispose(), 2000)).catch(() => undefined);
    }
  }
  return p;
}

const depthCache = new Map<string, Promise<Texture | null>>();

/** Depth maps are small (about 200 KB) and optional: a missing one only means no walking effect. */
function loadDepth(url: string): Promise<Texture | null> {
  let p = depthCache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then(
      (tex) => {
        tex.minFilter = tex.magFilter = NearestFilter; // packed values must not be averaged
        tex.generateMipmaps = false;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        return tex;
      },
      () => null,
    );
    depthCache.set(url, p);
  }
  return p;
}

/** An 8K panorama, decoded off the main thread; the caller owns (and disposes) the texture. */
async function loadSharp(url: string, signal: AbortSignal): Promise<Texture> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none' });
  const tex = new Texture(bmp as unknown as HTMLImageElement);
  tex.colorSpace = SRGBColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.minFilter = LinearFilter;
  tex.wrapS = RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function disposeSharp(tex: Texture) {
  (tex.image as ImageBitmap | null)?.close?.();
  tex.dispose();
}

/** Direction for a bearing (degrees) and a downward pitch (radians), in the viewer's frame. */
function dir(bearing: number, down: number) {
  const b = bearing * DEG;
  return new Vector3(-Math.sin(b) * Math.cos(down), -Math.sin(down), -Math.cos(b) * Math.cos(down));
}

export function PanoViewer({ className, ...props }: PanoViewerProps) {
  return (
    <div className={className} style={{ touchAction: 'none', cursor: 'grab' }}>
      <Canvas
        camera={{ fov: 75, near: 0.05, far: 200, position: [0, 0, 0] }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
        flat
        onCreated={({ gl }) => gl.setClearColor('#0B1622')}
      >
        <Pano {...props} />
      </Canvas>
    </div>
  );
}

/**
 * One panorama: two lightings of the same stop mixed in the shader, plus an overall opacity. The mesh is a sphere, or
 * while walking the room's own shape; the image is projected from the stop's centre, so standing still looks identical.
 */
function panoMaterial(shown: boolean): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      mapA: { value: null },
      mapB: { value: null },
      mixAB: { value: 0 },
      opacity: { value: shown ? 1 : 0 },
      tear: { value: 0 },
      depthMap: { value: null },
      shapeMap: { value: null },
      hasDepth: { value: 0 },
      drape: { value: 0 },
      depthSize: { value: new Vector2(1024, 512) },
      cursor: { value: new Vector3(0, 0, 1) },
      cursorOn: { value: 0 },
    },
    vertexShader: `uniform sampler2D shapeMap; uniform float drape; varying vec3 vP;
      void main() {
        vec3 p = position;
        if (drape > 0.5) { // only while walking: standing still, a plain sphere shows the same and has no edges
          vec4 t = texture2D(shapeMap, uv);
          p = normalize(position) * (floor(t.r * 255.0 + 0.5) * 256.0 + floor(t.g * 255.0 + 0.5)) / 1000.0;
        }
        vP = p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform sampler2D mapA; uniform sampler2D mapB; uniform float mixAB; uniform float opacity; uniform float tear;
      uniform sampler2D depthMap; uniform float hasDepth; uniform vec2 depthSize; uniform vec3 cursor; uniform float cursorOn;
      varying vec3 vP;
      const float PI = 3.141592653589793;
      vec2 sphereUv(vec3 d) { return vec2(atan(d.z, -d.x) / (2.0 * PI), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / PI); }
      float tap(vec2 px) {
        vec4 t = texture2D(depthMap, (px + 0.5) / depthSize);
        return (floor(t.r * 255.0 + 0.5) * 256.0 + floor(t.g * 255.0 + 0.5)) / 1000.0;
      }
      float depthAt(vec2 uv) {
        vec2 p = uv * depthSize - 0.5; vec2 i = floor(p); vec2 f = p - i;
        return mix(mix(tap(i), tap(i + vec2(1, 0)), f.x), mix(tap(i + vec2(0, 1)), tap(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec3 d = normalize(vP);
        vec2 uv = sphereUv(d);
        // The image wraps behind you: pick whichever form of u is continuous here, or the seam shows as a line.
        float u2 = fract(uv.x) ;
        if (fwidth(u2) < fwidth(uv.x)) uv.x = u2;
        vec3 c = mix(texture2D(mapA, uv).rgb, texture2D(mapB, uv).rgb, mixAB);
        if (cursorOn > 0.01 && hasDepth > 0.5) {
          float far = depthAt(sphereUv(cursor));
          float r = 0.07 + 0.022 * far;
          float m = distance(d * depthAt(uv), cursor * far) / r;
          float e = 0.02 + 0.012 * far / r * 0.07;
          float ring = smoothstep(0.84 - e, 0.84 + e, m) * (1.0 - smoothstep(1.0 - e, 1.0 + e, m));
          float disc = 1.0 - smoothstep(0.82, 0.86, m);
          c = mix(c, vec3(1.0, 0.97, 0.9), (ring * 0.85 + disc * 0.16) * cursorOn);
        }
        float a = opacity;
        if (tear > 0.0) {
          // Passing close to things, the surface between them and the background is pure stretch: let the other room show.
          vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
          a *= mix(1.0, smoothstep(0.03, 0.12, abs(dot(n, d))), tear);
        }
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
    side: 2,
    transparent: true,
  });
}

/** A stop's lightings and whichever of them have arrived. */
/** The bearing `to`, expressed the shortest way round from `from`. */
const nearest = (to: number, from: number) => from + ((((to - from) % 360) + 540) % 360) - 180;

interface Layer {
  src: string;
  urls: string[];
  tex: (Texture | null)[];
  failed: boolean[];
  depth: Texture | null;
  shape: Texture | null;
  /** The 8K version of one of `urls`, once it has arrived. */
  sharp: { url: string; tex: Texture } | null;
}

const newLayer = (src: string, urls: string[]): Layer => ({ src, urls, tex: urls.map(() => null), failed: urls.map(() => false), depth: null, shape: null, sharp: null });

/** Indices of the two lightings `blend` sits between, and how far along. */
function span(n: number, blend: number): [number, number, number] {
  const b = Math.min(n - 1, Math.max(0, blend));
  const i = Math.min(n - 1, Math.floor(b));
  const j = Math.min(n - 1, i + 1);
  return [i, j, b - i];
}

/** Point a sphere's material at the lightings it should show; lightings still loading borrow the nearest one. */
function bind(m: ShaderMaterial, layer: Layer, blend: number) {
  const [i, j, k] = span(layer.urls.length, blend);
  const near = (x: number): Texture | null => {
    for (let d = 0; d < layer.urls.length; d++) {
      const a = layer.tex[x - d] ?? layer.tex[x + d];
      if (a) return a;
    }
    return null;
  };
  const a = layer.tex[i] ?? near(i);
  const b = layer.tex[j] ?? a;
  const fine = (x: number, t: Texture | null) => (layer.sharp && layer.sharp.url === layer.urls[x] ? layer.sharp.tex : t);
  m.uniforms.mapA!.value = fine(i, a);
  m.uniforms.mapB!.value = layer.tex[j] ? fine(j, b) : fine(i, a);
  m.uniforms.mixAB!.value = layer.tex[j] ? k : 0;
  m.uniforms.depthMap!.value = layer.depth;
  m.uniforms.shapeMap!.value = layer.shape;
  m.uniforms.hasDepth!.value = layer.depth ? 1 : 0;
  if (layer.depth) {
    const img = layer.depth.image as { width: number; height: number };
    (m.uniforms.depthSize!.value as Vector2).set(img.width, img.height);
  }
}

function Pano({ src, variants, blend = 0, yaw = 0, settle, hotspots = [], onHotspot, onView, onReady, onError, preload = [], depth, shape, step = null, hires, eyeHeight = 1.55, reducedMotion = false }: Omit<PanoViewerProps, 'className'>) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const backMat = useMemo(() => panoMaterial(true), []);
  const frontMat = useMemo(() => panoMaterial(false), []);
  useEffect(
    () => () => {
      backMat.dispose();
      frontMat.dispose();
    },
    [backMat, frontMat],
  );
  const back = useRef<Layer | null>(null);
  const front = useRef<Layer | null>(null);
  const blendRef = useRef(blend);
  blendRef.current = blend;
  const [shown, setShown] = useState<string | null>(null);
  const fade = useRef(1);
  const frontMesh = useRef<Mesh>(null);
  /** The walk under way: where the new stop stands as seen from the old one, and how long it takes. */
  const walk = useRef<{ to: Vector3; seconds: number } | null>(null);
  const cursor = useRef<Cursor>({ x: 0, y: 0, on: false, shown: 0 });
  const dropSharp = (l: Layer | null) => {
    if (!l?.sharp) return;
    disposeSharp(l.sharp.tex);
    l.sharp = null;
  };
  /** The new stop becomes the one we stand in. */
  const arrive = () => {
    if (!front.current) return;
    dropSharp(back.current);
    back.current = front.current;
    front.current = null;
    walk.current = null;
    camera.position.set(0, 0, 0);
  };
  useEffect(
    () => () => {
      dropSharp(back.current);
      dropSharp(front.current);
    },
    [],
  );
  const view = useRef<ViewState>({ yaw, pitch: -4 * DEG, fov: 75, vy: 0, vp: 0, step: 0, goal: null, settle: null });
  const lastReport = useRef({ yaw: NaN, fov: NaN });
  const ready = useRef(false);
  const maxAniso = gl.capabilities.getMaxAnisotropy();
  const urls = useMemo(() => (variants?.length ? variants : [src]), [variants, src]);

  /** Load the lightings a layer needs for the current blend; resolves once each has arrived or failed. */
  const need = (layer: Layer, b: number): Promise<void> => {
    const [i, j, k] = span(layer.urls.length, b);
    const want = k > 0 ? [i, j] : [i];
    // A missing lighting (not rendered yet) falls back to the stop's own panorama.
    const home = Math.max(0, layer.urls.indexOf(layer.src));
    const one = (x: number): Promise<void> =>
      layer.tex[x] || layer.failed[x]
        ? Promise.resolve()
        : loadPano(layer.urls[x]!, maxAniso).then(
            (t) => {
              layer.tex[x] = t;
            },
            () => {
              layer.failed[x] = true;
              return x === home ? undefined : one(home);
            },
          );
    return Promise.all(want.map(one)).then(() => undefined);
  };

  // Walk to a new stop: its panorama fades in on the inner sphere, then becomes the backdrop.
  useEffect(() => {
    let live = true;
    const layer = newLayer(src, urls);
    const maps = [depth ? loadDepth(depth).then((t) => void (layer.depth = t)) : null, shape ? loadDepth(shape).then((t) => void (layer.shape = t)) : null];
    Promise.all([need(layer, blendRef.current), ...maps]).then(() => {
      if (!live) return;
      if (!layer.tex.some(Boolean)) {
        onError?.(src);
        return;
      }
      const v = view.current;
      v.vy = v.vp = 0;
      if (!back.current) {
        back.current = layer;
        fade.current = 1;
        v.yaw = yaw;
      } else {
        arrive(); // a new destination picked mid-walk: finish this one first
        front.current = layer;
        fade.current = reducedMotion ? 1 : 0;
        const real = !!step && !!layer.shape && !!back.current.shape && !reducedMotion;
        // Plan +x is the viewer's -x, plan +y (the view) its -z: see dir().
        walk.current = real ? { to: new Vector3(-step[0], 0, -step[1]), seconds: Math.min(2, 0.9 + 0.13 * Math.hypot(...step)) } : null;
        v.step = reducedMotion || real ? 0 : 1;
        v.goal = nearest(yaw, v.yaw);
        v.settle = real && settle !== undefined ? settle : null;
        if (reducedMotion) arrive();
      }
      setShown(src);
      if (!ready.current) {
        ready.current = true;
        onReady?.();
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Same stop, new lighting set (e.g. the variants were resolved after the stop): swap in place.
  useEffect(() => {
    const b = back.current;
    if (!b || b.src !== src || b.urls.join() === urls.join()) return;
    const layer = newLayer(src, urls);
    need(layer, blendRef.current).then(() => {
      if (back.current?.src !== src || !layer.tex.some(Boolean)) return;
      layer.depth = back.current.depth;
      layer.shape = back.current.shape;
      dropSharp(back.current);
      back.current = layer;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urls]);

  // Time of day: fetch the lightings either side of the new blend (the shader mixes them every frame).
  useEffect(() => {
    if (back.current) void need(back.current, blend);
    if (front.current) void need(front.current, blend);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blend]);

  // Standing still: swap in the 8K version of what is on screen.
  const rest = Math.abs(blend - Math.round(blend)) < 0.02 ? Math.min(urls.length - 1, Math.max(0, Math.round(blend))) : -1;
  useEffect(() => {
    const url = rest >= 0 ? urls[rest]! : null;
    const big = url && hires?.(url);
    if (!url || !big || gl.capabilities.maxTextureSize < 8192 || typeof createImageBitmap === 'undefined') return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      loadSharp(big, stop.signal).then(
        (tex) => {
          const l = [back.current, front.current].find((x) => x?.src === src && x.urls.includes(url));
          if (stop.signal.aborted || !l) return disposeSharp(tex);
          gl.initTexture(tex);
          dropSharp(l);
          l.sharp = { url, tex };
        },
        () => undefined, // not rendered at 8K, or the visitor has moved on: the 4K stays
      );
    }, 1600);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [src, urls, rest, hires, gl]);

  useEffect(() => {
    const t = setTimeout(() => {
      for (const u of preload) {
        const img = new Image();
        img.decoding = 'async';
        img.src = u;
      }
    }, 800);
    return () => clearTimeout(t);
  }, [preload]);

  /** Walk towards a bearing: to the stop nearest the spot pointed at, if there is one that way. */
  const walkTo = (b: number, distance: number | null, reach: number) => {
    let best: string | null = null;
    let score = Infinity;
    for (const h of hotspots) {
      const off = Math.abs(((((h.bearing - b) % 360) + 540) % 360) - 180);
      if (off > reach) continue;
      const k = distance === null ? off / 20 + h.distance / 6 : Math.hypot(h.distance * Math.cos(off * DEG) - distance, h.distance * Math.sin(off * DEG));
      if (k < score) [best, score] = [h.id, k];
    }
    if (best) onHotspot?.(best);
  };
  const walkRef = useRef(walkTo);
  walkRef.current = walkTo;
  const floor = (x: number, y: number) => {
    const d = new Vector3((x / size.width) * 2 - 1, 1 - (y / size.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    return { b: Math.atan2(-d.x, -d.z) / DEG, d: d.y < -0.08 ? (eyeHeight * Math.hypot(d.x, d.z)) / -d.y : null };
  };
  const floorRef = useRef(floor);
  floorRef.current = floor;
  const actions = useMemo<Actions>(
    () => ({
      click: (x, y) => {
        const f = floorRef.current(x, y);
        walkRef.current(f.b, f.d, 40);
      },
      forward: (back) => walkRef.current(view.current.yaw + (back ? 180 : 0), null, 50),
    }),
    [],
  );
  useControls(view, cursor, actions);

  const spots = useMemo(
    () =>
      hotspots.map((h) => {
        const d = Math.max(0.8, h.distance);
        const down = Math.atan2(eyeHeight, d);
        return { ...h, pos: dir(h.bearing, down).multiplyScalar(Math.hypot(d, eyeHeight)) };
      }),
    [hotspots, eyeHeight],
  );
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  useFrame((_, dt) => {
    const v = view.current;
    // Inertia after a flick.
    if (Math.abs(v.vy) > 1e-4 || Math.abs(v.vp) > 1e-4) {
      v.yaw += v.vy * dt * 60;
      v.pitch += v.vp * dt * 60;
      const k = Math.exp(-dt * 6);
      v.vy *= k;
      v.vp *= k;
    }
    if (v.settle !== null && fade.current > 0.5) {
      v.goal = nearest(v.settle, v.yaw);
      v.settle = null;
    }
    if (v.goal !== null) {
      const d = v.goal - v.yaw;
      v.yaw += d * (1 - Math.exp(-dt * 4.5));
      v.pitch *= Math.exp(-dt * 3);
      if (Math.abs(d) < 0.2) v.goal = null;
    }
    v.pitch = Math.max(-85 * DEG, Math.min(85 * DEG, v.pitch));
    // Walk (or, without depth, cross-fade with a slight forward "step").
    const w = walk.current;
    if (front.current && fade.current < 1) {
      fade.current = Math.min(1, fade.current + Math.min(dt, 0.05) / (w ? w.seconds : 0.7));
      if (fade.current >= 1) arrive();
    }
    let opacity = fade.current;
    if (front.current && w) {
      const f = fade.current;
      camera.position.copy(w.to).multiplyScalar(f * f * (3 - 2 * f));
      const o = Math.max(0, Math.min(1, (f - 0.2) / 0.5));
      opacity = o * o * (3 - 2 * o);
    }
    frontMesh.current?.position.copy(front.current && w ? w.to : ORIGIN);
    if (back.current) bind(backMat, back.current, blendRef.current);
    if (front.current) bind(frontMat, front.current, blendRef.current);
    backMat.uniforms.drape!.value = frontMat.uniforms.drape!.value = front.current && w ? 1 : 0;
    // Cross-fade: the new room fades in over the old. Walking: the old room, torn open where it stretches, fades out
    // over the new one.
    const walking = !!front.current && !!w;
    if (frontMesh.current) frontMesh.current.renderOrder = walking ? 0 : 2;
    frontMat.uniforms.opacity!.value = walking ? 1 : front.current ? opacity : 0;
    backMat.uniforms.opacity!.value = walking ? 1 - opacity : 1;
    backMat.uniforms.tear!.value = walking ? Math.min(1, fade.current / 0.12) : 0;
    // The ring on whatever surface is under the cursor.
    const cur = cursor.current;
    cur.shown += ((cur.on && !front.current ? 1 : 0) - cur.shown) * (1 - Math.exp(-dt * 12));
    backMat.uniforms.cursorOn!.value = cur.shown;
    if (cur.shown > 0.01) {
      const d = RAY.set((cur.x / size.width) * 2 - 1, 1 - (cur.y / size.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      (backMat.uniforms.cursor!.value as Vector3).set(-d.z, d.y, -d.x); // into the sphere's own frame
    }
    frontMat.visible = !!front.current;
    backMat.visible = !!back.current;
    v.step = Math.max(0, v.step - dt / 0.9);
    const ease = v.step * v.step;
    const fov = v.fov * (1 - 0.16 * ease);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.rotation.set(v.pitch, v.yaw * DEG, 0, 'YXZ');
    // Markers behind you: <Html> forgets to hide them after a resize and would draw them mirrored in the sky.
    camera.getWorldDirection(RAY);
    for (const h of spots) {
      const el = buttons.current.get(h.id);
      if (el) el.style.visibility = h.pos.dot(RAY) > 0.1 ? 'visible' : 'hidden';
    }
    const hfov = (2 * Math.atan(Math.tan((fov * DEG) / 2) * (size.width / Math.max(1, size.height)))) / DEG;
    const last = lastReport.current;
    if (onView && (!(Math.abs(last.yaw - v.yaw) < 0.5) || !(Math.abs(last.fov - hfov) < 0.5))) {
      last.yaw = v.yaw;
      last.fov = hfov;
      onView(((v.yaw % 360) + 540) % 360 - 180, hfov);
    }
  });

  return (
    <>
      {/* Inside-out spheres: mirrored on x so the image reads correctly from the centre, turned so u = 0.5 faces -z. */}
      <mesh
        scale={[-1, 1, 1]}
        rotation={[0, -Math.PI / 2, 0]}
        renderOrder={1}
        material={backMat}
        frustumCulled={false}
        onBeforeRender={(g) => g.clearDepth()} // each room is hidden only by itself
      >
        <sphereGeometry args={[R, 256, 128]} />
      </mesh>
      <mesh
        ref={frontMesh}
        scale={[-1, 1, 1]}
        rotation={[0, -Math.PI / 2, 0]}
        renderOrder={2}
        material={frontMat}
        frustumCulled={false}
        onBeforeRender={(g) => g.clearDepth()}
      >
        <sphereGeometry args={[R * 0.98, 256, 128]} />
      </mesh>
      {shown === src &&
        spots.map((h) => (
          <group key={h.id} position={h.pos}>
            <Html center zIndexRange={[20, 0]}>
              <button
                ref={(el) => {
                  if (el) buttons.current.set(h.id, el);
                  else buttons.current.delete(h.id);
                }}
                type="button"
                onClick={() => onHotspot?.(h.id)}
                onPointerDown={(e) => e.stopPropagation()}
                className={`pano-spot${h.quiet ? ' pano-spot-quiet' : ''}`}
              >
                <span className="pano-spot-ring" aria-hidden />
                <span className="pano-spot-label">{h.label}</span>
              </button>
            </Html>
          </group>
        ))}
    </>
  );
}

const ORIGIN = new Vector3();
const RAY = new Vector3();

/** Mouse position over the panorama (pixels) and how visible the ring is. */
type Cursor = { x: number; y: number; on: boolean; shown: number };
interface Actions {
  /** A click or tap (not a drag) at canvas pixels. */
  click: (x: number, y: number) => void;
  /** W / S: walk the way you are facing, or back. */
  forward: (back: boolean) => void;
}
type ViewState = { yaw: number; pitch: number; fov: number; vy: number; vp: number; step: number; goal: number | null; settle: number | null };

/** Pointer drag (with inertia), pinch and wheel zoom, arrow keys, click-to-walk and W / S. */
function useControls(view: RefObject<ViewState>, cursor: RefObject<Cursor>, actions: Actions) {
  const el = useThree((s) => s.gl.domElement);
  const size = useThree((s) => s.size);
  useEffect(() => {
    const target = el.parentElement ?? el;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let last = { x: 0, y: 0, t: 0 };
    const perPx = () => view.current.fov / Math.max(1, size.height);

    let tap: { x: number; y: number; t: number } | null = null;
    const local = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      // Only over the picture itself: buttons and labels have their own cursor.
      Object.assign(cursor.current, local(e), { on: e.target === el && pts.size === 0 });
    };
    const leave = () => {
      cursor.current.on = false;
    };

    const down = (e: PointerEvent) => {
      tap = pts.size === 0 && e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
      cursor.current.on = false;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      target.setPointerCapture?.(e.pointerId);
      view.current.vy = view.current.vp = 0;
      view.current.goal = view.current.settle = null;
      last = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      (target as HTMLElement).style.cursor = 'grabbing';
    };
    const move = (e: PointerEvent) => {
      hover(e);
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) tap = null;
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 2) {
        p.x = e.clientX;
        p.y = e.clientY;
        const [a, b] = [...pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) view.current.fov = clampFov(view.current.fov * (pinch / d));
        pinch = d;
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      const k = perPx();
      view.current.yaw += dx * k;
      view.current.pitch += dy * k * DEG;
      const now = performance.now();
      const dt = Math.max(1, now - last.t);
      view.current.vy = ((dx * k) / dt) * 16;
      view.current.vp = ((dy * k * DEG) / dt) * 16;
      last = { x: e.clientX, y: e.clientY, t: now };
    };
    const up = (e: PointerEvent) => {
      const known = pts.delete(e.pointerId);
      if (known && tap && e.type === 'pointerup' && performance.now() - tap.t < 350) {
        const p = local(e);
        actions.click(p.x, p.y);
      }
      tap = null;
      if (pts.size < 2) pinch = 0;
      if (performance.now() - last.t > 80) view.current.vy = view.current.vp = 0;
      (target as HTMLElement).style.cursor = 'grab';
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      view.current.fov = clampFov(view.current.fov * Math.exp(e.deltaY * 0.001));
    };
    const key = (e: KeyboardEvent) => {
      const step = 6;
      if (e.key === 'ArrowLeft') view.current.yaw += step;
      else if (e.key === 'ArrowRight') view.current.yaw -= step;
      else if (e.key === 'ArrowUp') view.current.pitch += step * DEG;
      else if (e.key === 'ArrowDown') view.current.pitch -= step * DEG;
      else if (e.key === '+' || e.key === '=') view.current.fov = clampFov(view.current.fov - 6);
      else if (e.key === '-') view.current.fov = clampFov(view.current.fov + 6);
      else if ((e.key === 'w' || e.key === 'W' || e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!e.repeat) actions.forward(e.key.toLowerCase() === 's');
      } else return;
      e.preventDefault();
    };
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    target.addEventListener('pointerleave', leave);
    target.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      target.removeEventListener('pointerleave', leave);
      target.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
    };
  }, [el, size.height, view, cursor, actions]);
}

const clampFov = (f: number) => Math.max(35, Math.min(95, f));
