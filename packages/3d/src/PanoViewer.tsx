'use client';

import { Html } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { type PerspectiveCamera, SRGBColorSpace, ShaderMaterial, type Texture, TextureLoader, Vector3 } from 'three';

/**
 * Equirectangular panorama viewer (the 360° tours).
 *
 * Bearings are degrees in the plan, 0 = straight ahead in the image centre, +90 = a quarter turn to the left
 * (the plan's +x, see the tour data). Drag / swipe to look around, wheel / pinch to zoom, arrow keys too.
 * A new `src` cross-fades in while the camera eases a little forward, like taking a step.
 * A stop can come in several lightings (`variants`, e.g. day / golden hour / night): `blend` mixes between them
 * in place, without the step.
 */
export interface PanoHotspot {
  id: string;
  /** Bearing from the current stop, degrees. */
  bearing: number;
  /** Floor distance in metres (places the marker on the floor). */
  distance: number;
  label: ReactNode;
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

/** One panorama on a sphere: two lightings of the same stop mixed in the shader, plus an overall opacity. */
function panoMaterial(transparent: boolean): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { mapA: { value: null }, mapB: { value: null }, mixAB: { value: 0 }, opacity: { value: transparent ? 0 : 1 } },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D mapA; uniform sampler2D mapB; uniform float mixAB; uniform float opacity; varying vec2 vUv;
      void main() {
        vec3 c = mix(texture2D(mapA, vUv).rgb, texture2D(mapB, vUv).rgb, mixAB);
        gl_FragColor = vec4(c, opacity);
        #include <colorspace_fragment>
      }`,
    side: 2,
    transparent,
    depthWrite: false,
  });
}

/** A stop's lightings and whichever of them have arrived. */
interface Layer {
  src: string;
  urls: string[];
  tex: (Texture | null)[];
  failed: boolean[];
}

const newLayer = (src: string, urls: string[]): Layer => ({ src, urls, tex: urls.map(() => null), failed: urls.map(() => false) });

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
  m.uniforms.mapA!.value = a;
  m.uniforms.mapB!.value = b;
  m.uniforms.mixAB!.value = layer.tex[j] ? k : 0;
}

function Pano({ src, variants, blend = 0, yaw = 0, hotspots = [], onHotspot, onView, onReady, onError, preload = [], eyeHeight = 1.55, reducedMotion = false }: Omit<PanoViewerProps, 'className'>) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const backMat = useMemo(() => panoMaterial(false), []);
  const frontMat = useMemo(() => panoMaterial(true), []);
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
  const view = useRef<ViewState>({ yaw, pitch: -4 * DEG, fov: 75, vy: 0, vp: 0, step: 0, goal: null });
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
    need(layer, blendRef.current).then(() => {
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
        front.current = layer;
        fade.current = reducedMotion ? 1 : 0;
        v.step = reducedMotion ? 0 : 1;
        v.goal = v.yaw + ((((yaw - v.yaw) % 360) + 540) % 360) - 180; // shortest way round
        if (reducedMotion) {
          back.current = layer;
          front.current = null;
        }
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
      if (back.current?.src === src && layer.tex.some(Boolean)) back.current = layer;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urls]);

  // Time of day: fetch the lightings either side of the new blend (the shader mixes them every frame).
  useEffect(() => {
    if (back.current) void need(back.current, blend);
    if (front.current) void need(front.current, blend);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blend]);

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

  useControls(view);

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
    if (v.goal !== null) {
      const d = v.goal - v.yaw;
      v.yaw += d * (1 - Math.exp(-dt * 4.5));
      v.pitch *= Math.exp(-dt * 3);
      if (Math.abs(d) < 0.2) v.goal = null;
    }
    v.pitch = Math.max(-85 * DEG, Math.min(85 * DEG, v.pitch));
    // Cross-fade + a slight forward "step".
    if (front.current && fade.current < 1) {
      fade.current = Math.min(1, fade.current + dt / 0.7);
      if (fade.current >= 1) {
        back.current = front.current;
        front.current = null;
      }
    }
    if (back.current) bind(backMat, back.current, blendRef.current);
    if (front.current) bind(frontMat, front.current, blendRef.current);
    frontMat.uniforms.opacity!.value = front.current ? fade.current : 0;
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
    const hfov = (2 * Math.atan(Math.tan((fov * DEG) / 2) * (size.width / Math.max(1, size.height)))) / DEG;
    const last = lastReport.current;
    if (onView && (!(Math.abs(last.yaw - v.yaw) < 0.5) || !(Math.abs(last.fov - hfov) < 0.5))) {
      last.yaw = v.yaw;
      last.fov = hfov;
      onView(((v.yaw % 360) + 540) % 360 - 180, hfov);
    }
  });

  const spots = useMemo(
    () =>
      hotspots.map((h) => {
        const d = Math.max(0.8, h.distance);
        const down = Math.atan2(eyeHeight, d);
        return { ...h, pos: dir(h.bearing, down).multiplyScalar(Math.hypot(d, eyeHeight)) };
      }),
    [hotspots, eyeHeight],
  );

  return (
    <>
      {/* Inside-out spheres: mirrored on x so the image reads correctly from the centre, turned so u = 0.5 faces -z. */}
      <mesh scale={[-1, 1, 1]} rotation={[0, -Math.PI / 2, 0]} renderOrder={0} material={backMat}>
        <sphereGeometry args={[R, 96, 48]} />
      </mesh>
      <mesh scale={[-1, 1, 1]} rotation={[0, -Math.PI / 2, 0]} renderOrder={1} material={frontMat}>
        <sphereGeometry args={[R * 0.98, 96, 48]} />
      </mesh>
      {shown === src &&
        spots.map((h) => (
          <group key={h.id} position={h.pos}>
            <Html center zIndexRange={[20, 0]}>
              <button
                type="button"
                onClick={() => onHotspot?.(h.id)}
                onPointerDown={(e) => e.stopPropagation()}
                className="pano-spot"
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

type ViewState = { yaw: number; pitch: number; fov: number; vy: number; vp: number; step: number; goal: number | null };

/** Pointer drag (with inertia), pinch and wheel zoom, arrow keys. */
function useControls(view: RefObject<ViewState>) {
  const el = useThree((s) => s.gl.domElement);
  const size = useThree((s) => s.size);
  useEffect(() => {
    const target = el.parentElement ?? el;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let last = { x: 0, y: 0, t: 0 };
    const perPx = () => view.current.fov / Math.max(1, size.height);

    const down = (e: PointerEvent) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      target.setPointerCapture?.(e.pointerId);
      view.current.vy = view.current.vp = 0;
      view.current.goal = null;
      last = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      (target as HTMLElement).style.cursor = 'grabbing';
    };
    const move = (e: PointerEvent) => {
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
      pts.delete(e.pointerId);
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
      else return;
      e.preventDefault();
    };
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    target.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      target.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
    };
  }, [el, size.height, view]);
}

const clampFov = (f: number) => Math.max(35, Math.min(95, f));
