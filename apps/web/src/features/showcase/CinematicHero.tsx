'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from '@/i18n/routing';
import { ringChars } from '@/features/site/motion-math';
import manifest from '../../../public/cinematic/manifest.json';
import { clamp01, diveState, layerCss, type Box, type LayerT, type Rect4 } from './dive';

/**
 * Full-screen scroll-dive hero built from photoreal Cycles renders (assets/models/source/cinematic.py).
 * A pinned stage plays one continuous camera move driven only by scroll; it reverses exactly on scroll-up.
 * Landscape and portrait render sets are picked by the same media query in CSS (<picture>) and JS.
 */

const BASE = '/cinematic';
const PORTRAIT_MQ = '(max-aspect-ratio: 1/1)';
type Orient = 'landscape' | 'portrait';
const CROWN: Record<Orient, Rect4> = {
  landscape: manifest.orientations.landscape.crown as Rect4,
  portrait: manifest.orientations.portrait.crown as Rect4,
};

/** `priority`: high for the opening shot's sky and towers, low for the terrace shot revealed deep into the scroll. */
function Layer({ file, priority, className, layerRef }: { file: string; priority?: 'high' | 'low'; className?: string; layerRef?: (el: HTMLElement | null) => void }) {
  return (
    <picture ref={layerRef} className={`dive-layer ${className ?? ''}`}>
      <source media={PORTRAIT_MQ} srcSet={`${BASE}/portrait/${file}`} />
      <img
        src={`${BASE}/landscape/${file}`}
        alt=""
        decoding="async"
        draggable={false}
        fetchPriority={priority ?? 'auto'}
        className="h-full w-full select-none"
      />
    </picture>
  );
}

/**
 * Brand ornaments that live in the towers' depth plane (and move with them through the dive). Each exists twice:
 * a back copy between the sky and the towers, and a front copy over the towers, so the building rises *through*
 * the wordmark (solid letters behind, hairline outline in front keeps the hidden strokes legible) and the ring
 * of text passes behind the glass and comes round in front of it. Latin brand mark in both locales; decorative.
 */
const WORDMARK = ['AZURE', 'CREST'];
const RING = ringChars('AZURE CREST  ✦  RESIDENCES ON THE LAGOON  ✦  ', 88);

function Wordmark({ variant }: { variant: 'solid' | 'line' }) {
  let k = 0;
  return (
    <div className={`hero-wordmark is-${variant}`} data-wordmark>
      {WORDMARK.map((word, wi) => (
        <span key={word} className="wm-word">
          {Array.from(word).map((ch, ci) => (
            <span key={ci} className="wm-l">
              <span style={{ '--d': `${300 + k++ * 75}ms` } as CSSProperties}>{ch}</span>
            </span>
          ))}
          {wi < WORDMARK.length - 1 ? ' ' : null}
        </span>
      ))}
    </div>
  );
}

function Ring({ back = false }: { back?: boolean }) {
  // The back copy faces inwards, so its letters run right-to-left across the screen: reverse them to read.
  const chars = back ? [...RING].reverse() : RING;
  return (
    <div className={`hero-ring ${back ? 'is-back' : ''}`}>
      <div className="hero-ring-tilt">
        <div className="hero-ring-spin" style={{ '--step': `${360 / chars.length}deg` } as CSSProperties}>
          {chars.map((c, i) => (
            <span key={i} className="hero-ring-char" style={{ '--i': i } as CSSProperties}>
              {c === ' ' ? ' ' : c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CinematicHero({ eyebrow }: { eyebrow?: string }) {
  const t = useTranslations('hero');
  const track = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const portal = useRef<HTMLDivElement>(null);
  const els = useRef<Record<string, HTMLElement | null>>({});
  const intro = useRef<HTMLDivElement>(null);
  const outro = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setStill(reduce);
    const portraitMq = window.matchMedia(PORTRAIT_MQ);
    let box: Box = { vw: 1, vh: 1, fw: 1, fh: 1 };
    let orient: Orient = 'landscape';
    let shown = -1;
    let target = 0;
    let current = 0;
    let raf = 0;
    let last = performance.now();

    const measure = () => {
      orient = portraitMq.matches ? 'portrait' : 'landscape';
      const r = frame.current?.getBoundingClientRect();
      box = { vw: window.innerWidth, vh: window.innerHeight, fw: r?.width ?? 1, fh: r?.height ?? 1 };
      shown = -1;
      // On very wide screens the cover-fit frame is cropped top and bottom and the wordmark would slide under the
      // fixed header: nudge it down just enough (offsetTop ignores the dive transforms).
      const wm = els.current.ornBack?.querySelector<HTMLElement>('[data-wordmark]');
      const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 96;
      const top = wm ? (box.vh - box.fh) / 2 + wm.offsetTop : Infinity;
      const push = `${Math.max(0, Math.round(headerBottom + 12 - top))}px`;
      for (const k of ['ornBack', 'ornFront']) els.current[k]?.style.setProperty('--wm-push', push);
    };
    const readScroll = () => {
      const el = track.current;
      if (!el) return 0;
      const span = el.offsetHeight - window.innerHeight;
      const p = span > 0 ? (window.scrollY - el.offsetTop) / span : 0;
      return Math.min(1, Math.max(0, (p - 0.02) / 0.96));
    };

    const apply = (u: number) => {
      const s = diveState(u, CROWN[orient], box);
      const origin = `${(s.origin[0] * 100).toFixed(2)}% ${(s.origin[1] * 100).toFixed(2)}%`;
      const set = (key: string, l: LayerT, o = origin) => {
        const el = els.current[key];
        if (!el) return;
        el.style.transformOrigin = o;
        el.style.transform = layerCss(l);
        el.style.opacity = l.o.toFixed(3);
      };
      set('bg', s.bg);
      set('towers', s.towers);
      // The ornaments ride with the towers and dissolve as the camera pushes in; the ring stops spinning once gone.
      const orn = { ...s.towers, o: clamp01(1 - u / 0.15) };
      set('ornBack', orn);
      set('ornFront', orn);
      stage.current?.classList.toggle('hero-still', orn.o <= 0); // on a node whose className React never rewrites
      set('mid', s.mid);
      set('fgL', s.fgLeft, '25% 100%');
      set('fgR', s.fgRight, '75% 100%');
      set('view', s.view, '50% 45%');
      set('terrace', s.terrace, '50% 100%');
      const p = portal.current;
      if (p) {
        const q = s.portal;
        p.style.clipPath = `inset(${q.top.toFixed(1)}px ${q.right.toFixed(1)}px ${q.bottom.toFixed(1)}px ${q.left.toFixed(1)}px round ${q.radius.toFixed(1)}px)`;
        p.style.opacity = q.o.toFixed(3);
        p.style.visibility = q.o > 0 ? 'visible' : 'hidden';
      }
      if (intro.current) {
        intro.current.style.opacity = s.intro.toFixed(3);
        intro.current.style.transform = `translate3d(0, ${(-40 * (1 - s.intro)).toFixed(1)}px, 0)`;
      }
      if (outro.current) {
        outro.current.style.opacity = s.outro.toFixed(3);
        outro.current.style.transform = `translate3d(0, ${(24 * (1 - s.outro)).toFixed(1)}px, 0)`;
        outro.current.style.pointerEvents = s.outro > 0.6 ? 'auto' : 'none';
      }
    };

    // The loop only runs while the dive is easing towards the scroll position; once settled it sleeps until the
    // next scroll event, so the rest of the page (and the 3D model further down) isn't sharing the main thread.
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      target = readScroll();
      current += (target - current) * (1 - Math.exp(-dt * 7.5)); // inertial smoothing, no scroll hijack
      if (Math.abs(target - current) < 0.0002) current = target;
      if (Math.abs(current - shown) > 0.00001) {
        apply(current);
        shown = current;
      }
      raf = current === target ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    measure();
    const onResize = () => {
      measure();
      apply(reduce ? 0 : current);
    };
    window.addEventListener('resize', onResize);
    if (!reduce) window.addEventListener('scroll', wake, { passive: true });
    portraitMq.addEventListener('change', onResize);
    if (reduce) {
      apply(0);
    } else {
      current = target = readScroll();
      apply(current);
    }

    // Reveal as soon as the sky + towers have decoded (5 s failsafe); the rest stream in behind.
    const imgs = Array.from(frame.current?.querySelectorAll<HTMLImageElement>('img[fetchpriority="high"]') ?? []);
    const done = () => setReady(true);
    const failsafe = window.setTimeout(done, 5000);
    Promise.allSettled(imgs.map((i) => i.decode())).then(() => {
      window.clearTimeout(failsafe);
      done();
    });

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(failsafe);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', wake);
      portraitMq.removeEventListener('change', onResize);
    };
  }, []);

  const ref = (key: string) => (el: HTMLElement | null) => {
    els.current[key] = el;
  };

  return (
    <section
      ref={track}
      className={`dive-track relative bg-night ${ready ? 'hero-ready' : ''}`}
      style={{ height: still ? '100svh' : '420svh' }} aria-label={t('aria')}>
      <div ref={stage} className="sticky top-0 h-[100svh] overflow-hidden">
        <div className={`absolute inset-0 transition-opacity duration-[1200ms] ease-luxe ${ready ? 'opacity-100' : 'opacity-0'}`}>
          {/* Shot A: across the lagoon */}
          <div ref={frame} className="dive-frame">
            <Layer file="A-bg.webp" priority="high" layerRef={ref('bg')} />
            <div ref={ref('ornBack')} className="dive-layer hero-orn" dir="ltr" aria-hidden>
              <Wordmark variant="solid" />
              <Ring back />
            </div>
            <Layer file="A-towers.webp" priority="high" layerRef={ref('towers')} />
            <div ref={ref('ornFront')} className="dive-layer hero-orn" dir="ltr" aria-hidden>
              <Wordmark variant="line" />
              <p className="hero-sub">{t('subtitle')}</p>
              <Ring />
            </div>
            <Layer file="A-mid.webp" layerRef={ref('mid')} />
            <Layer file="A-fg.webp" layerRef={ref('fgL')} className="[clip-path:inset(0_50%_0_0)]" />
            <Layer file="A-fg.webp" layerRef={ref('fgR')} className="[clip-path:inset(0_0_0_50%)]" />
          </div>
          {/* Shot C: the sky terrace, revealed through the crown */}
          <div ref={portal} className="absolute inset-0 invisible" style={{ willChange: 'clip-path, opacity' }}>
            <div className="dive-frame">
              <Layer file="C-view.webp" priority="low" layerRef={ref('view')} />
              <Layer file="C-terrace.webp" priority="low" layerRef={ref('terrace')} />
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-night/70 via-night/10 to-transparent" />
          </div>
        </div>

        {/* Opening bar: the wordmark above is the visual title; this carries location, tagline and the cue. */}
        <div ref={intro} className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-night/60 via-night/20 to-transparent px-5 pb-[max(24px,5vh)] pt-36 text-white md:px-12">
          <h1 className="sr-only">
            {t('title')} {t('subtitle')}
          </h1>
          <div className={`mx-auto flex max-w-7xl items-end justify-between gap-8 transition-all delay-[1500ms] duration-[1400ms] ease-luxe ${ready ? 'opacity-100' : 'translate-y-3 opacity-0'}`}>
            <div>
              <p className="eyebrow text-champagne-light">{eyebrow ?? t('eyebrow')}</p>
              <p className="mt-3 max-w-[16rem] font-display text-xl font-light italic leading-snug text-white/90 sm:max-w-none md:text-2xl">{t('tagline')}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-[11px] uppercase tracking-[0.28em] text-white/70 rtl:tracking-normal">
              <span className="hidden sm:inline">{t('scroll')}</span>
              <span className="relative block h-10 w-px overflow-hidden bg-white/25">
                <span className="absolute inset-x-0 top-0 h-3 animate-[cue_2.2s_ease-in-out_infinite] bg-white" />
              </span>
            </div>
          </div>
        </div>

        {/* Closing line, over the terrace */}
        <div ref={outro} className="absolute inset-x-0 bottom-0 px-5 pb-[max(40px,9vh)] text-center text-white opacity-0 md:px-12" style={{ pointerEvents: 'none' }}>
          <p className="eyebrow text-champagne-light">{t('outroEyebrow')}</p>
          <p className="mx-auto mt-4 max-w-3xl font-display text-[clamp(2.2rem,5vw,4.4rem)] font-light leading-[1.05]">{t('outro')}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/explorer" className="btn-luxe">
              {t('ctaExplore')}
            </Link>
            <a href="#experience" className="btn-ghost-light">
              {t('cta3d')}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
