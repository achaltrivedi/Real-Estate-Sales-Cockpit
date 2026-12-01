'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { SectionLabel, SplitWords } from '@/features/site';
import { RISE_BASE, RISE_CHAPTERS, RISE_FRAMES, chapterAt, frameAt, loadOrder, progressAt, riseFile } from './rise';

const PORTRAIT_MQ = '(max-aspect-ratio: 1/1)'; // same switch as the cinematic hero
type Orient = 'landscape' | 'portrait';

/**
 * "Watch it rise": a pinned stage that builds the towers from the bare plot to their first night as you scroll,
 * cross-fading between photoreal Cycles stills (assets/models/source/rise.py). Scroll-linked only: nothing plays
 * on its own, and scrolling up takes it apart again.
 */
export function RiseSequence() {
  const t = useTranslations('rise');
  const track = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [chapter, setChapter] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = track.current;
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!el || !cv || !ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const portraitMq = window.matchMedia(PORTRAIT_MQ);
    let orient: Orient = portraitMq.matches ? 'portrait' : 'landscape';
    let imgs: (HTMLImageElement | null)[] = [];
    let generation = 0;
    let started = false;
    let target = 0;
    let current = 0;
    let drawn = -1;
    let shownChapter = -1;
    let raf = 0;
    let last = performance.now();

    const readScroll = () => {
      const span = el.offsetHeight - window.innerHeight;
      const top = el.getBoundingClientRect().top + window.scrollY;
      return span > 0 ? Math.min(1, Math.max(0, (window.scrollY - top) / span)) : 0;
    };

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(cv.clientWidth * dpr);
      const h = Math.round(cv.clientHeight * dpr);
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      drawn = -1;
    };

    /** The nearest frame that has arrived, searching outwards from f. */
    const nearest = (f: number): HTMLImageElement | null => {
      for (let d = 0; d < RISE_FRAMES; d++) {
        const a = imgs[f - d];
        if (a) return a;
        const b = imgs[f + d];
        if (b) return b;
      }
      return null;
    };

    const cover = (img: HTMLImageElement, alpha: number) => {
      const s = Math.max(cv.width / img.naturalWidth, cv.height / img.naturalHeight);
      const w = img.naturalWidth * s;
      const h = img.naturalHeight * s;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
    };

    const draw = (frame: number) => {
      const i = Math.floor(frame);
      const k = frame - i;
      const a = imgs[i] ?? nearest(i);
      if (!a) return;
      cover(a, 1);
      const b = imgs[i + 1];
      if (b && k > 0.002) cover(b, k);
      ctx.globalAlpha = 1;
      drawn = frame;
    };

    const apply = (p: number) => {
      const f = frameAt(p);
      if (Math.abs(f - drawn) > 0.001) draw(f);
      if (bar.current) bar.current.style.transform = `scaleY(${p.toFixed(4)})`;
      const ch = chapterAt(f);
      if (ch !== shownChapter) {
        shownChapter = ch; // only touch React when the chapter actually changes, not on every frame of the scrub
        setChapter(ch);
      }
    };

    // Ease towards the scroll position, then sleep until the next scroll (as the hero does).
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      target = readScroll();
      current = reduce ? target : current + (target - current) * (1 - Math.exp(-dt * 9));
      if (Math.abs(target - current) < 0.0002) current = target;
      apply(current);
      raf = current === target ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => {
      if (raf || !started) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const load = () => {
      const gen = ++generation;
      imgs = new Array<HTMLImageElement | null>(RISE_FRAMES).fill(null);
      drawn = -1;
      const order = loadOrder();
      let next = 0;
      // A few parallel downloads, chapter openers first; each frame is drawn in as soon as it has decoded.
      const pump = () => {
        if (gen !== generation || next >= order.length) return;
        const f = order[next++]!;
        const img = new Image();
        img.decoding = 'async';
        img.src = `${RISE_BASE}/${orient}/${riseFile(f)}`;
        img
          .decode()
          .then(() => {
            if (gen !== generation) return;
            imgs[f] = img;
            setReady(true);
            drawn = -1;
            apply(current);
          })
          .catch(() => undefined)
          .finally(pump);
      };
      for (let i = 0; i < 4; i++) pump();
    };

    const start = () => {
      if (started) return;
      started = true;
      current = target = readScroll();
      size();
      load();
      apply(current);
    };
    // Only start downloading when the section is about to come into view.
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && start(), { rootMargin: '150% 0px' });
    io.observe(el);

    const onResize = () => {
      size();
      if (started) apply(current);
    };
    const onOrient = () => {
      orient = portraitMq.matches ? 'portrait' : 'landscape';
      size();
      if (started) load();
    };
    window.addEventListener('scroll', wake, { passive: true });
    window.addEventListener('resize', onResize);
    portraitMq.addEventListener('change', onOrient);
    return () => {
      generation++;
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', wake);
      window.removeEventListener('resize', onResize);
      portraitMq.removeEventListener('change', onOrient);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ticks jump to the start of their chapter (smoothly, unless the visitor prefers reduced motion). */
  const jump = (frame: number) => {
    const el = track.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: top + progressAt(frame + 0.4) * span, behavior: reduce ? 'auto' : 'smooth' });
  };

  const c = RISE_CHAPTERS[chapter]!;
  return (
    <section ref={track} className="relative bg-night" style={{ height: '560svh' }} aria-label={t('title')}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`${t('title')}: ${t(`chapters.${c.id}.title`)}`}
          className={`absolute inset-0 h-full w-full transition-opacity duration-[1200ms] ease-luxe ${ready ? 'opacity-100' : 'opacity-0'}`}
        />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-night/55 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-night/75 via-night/25 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 end-0 hidden w-72 from-night/50 to-transparent md:block ltr:bg-gradient-to-l rtl:bg-gradient-to-r" />

        {/* Title */}
        <div className="absolute inset-x-0 top-0 px-5 pt-32 text-white md:px-12 md:pt-28">
          <div className="mx-auto max-w-7xl">
            <SectionLabel index="02" tone="light" className="!text-champagne-light">
              {t('eyebrow')}
            </SectionLabel>
            <SplitWords as="h2" text={t('title')} className="mt-4 block font-display text-[clamp(2.6rem,5.6vw,5rem)] font-light leading-[1.02]" />
            <p className="reveal mt-3 max-w-md text-sm text-white/75">{t('intro')}</p>
          </div>
        </div>

        {/* The current chapter */}
        <div className="absolute inset-x-0 bottom-0 px-5 pb-[max(28px,7vh)] text-white md:px-12">
          <div className="mx-auto flex max-w-7xl items-end justify-between gap-8">
            <div key={c.id} className="max-w-xl animate-[riseIn_700ms_cubic-bezier(0.22,1,0.36,1)_both]">
              <p className="font-display text-sm tabular-nums text-champagne-light">
                {String(chapter + 1).padStart(2, '0')} <span className="text-white/45">/ {String(RISE_CHAPTERS.length).padStart(2, '0')}</span>
              </p>
              <p className="mt-2 font-display text-[clamp(2rem,4.2vw,3.6rem)] font-light leading-[1.02]">{t(`chapters.${c.id}.title`)}</p>
              <p className="mt-3 text-sm text-white/80 md:text-base">{t(`chapters.${c.id}.body`)}</p>
            </div>
            {chapter === RISE_CHAPTERS.length - 1 && (
              <a href="#experience" className="btn-ghost-light hidden shrink-0 animate-[riseIn_700ms_cubic-bezier(0.22,1,0.36,1)_both] sm:inline-flex">
                {t('cta')}
              </a>
            )}
          </div>
        </div>

        {/* Chapter rail */}
        <nav aria-label={t('chaptersLabel')} className="absolute end-4 top-1/2 hidden -translate-y-1/2 md:block md:end-8">
          <div className="relative flex h-[min(52vh,420px)] flex-col justify-between py-1">
            <span className="absolute inset-y-0 end-[5px] w-px bg-white/20" />
            <span ref={bar} className="absolute end-[5px] top-0 h-full w-px origin-top bg-champagne-light" style={{ transform: 'scaleY(0)' }} />
            {RISE_CHAPTERS.map((ch, i) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => jump(ch.frame)}
                aria-current={i === chapter ? 'step' : undefined}
                className="group relative flex items-center justify-end gap-3 text-end"
              >
                <span
                  className={`text-[10px] uppercase tracking-[0.18em] transition-colors [text-shadow:0_1px_10px_rgba(8,14,22,0.7)] rtl:tracking-normal ${
                    i === chapter ? 'text-white' : 'text-white/45 group-hover:text-white/80'
                  }`}
                >
                  {t(`chapters.${ch.id}.title`)}
                </span>
                <span
                  className={`block h-[11px] w-[11px] rounded-full border transition-all ${
                    i <= chapter ? 'border-champagne-light bg-champagne-light' : 'border-white/40 bg-night/40'
                  } ${i === chapter ? 'scale-110 shadow-[0_0_12px_2px_rgba(231,188,106,0.55)]' : ''}`}
                />
              </button>
            ))}
          </div>
        </nav>
      </div>
    </section>
  );
}
