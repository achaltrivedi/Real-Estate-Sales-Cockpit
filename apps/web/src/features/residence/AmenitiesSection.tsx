'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { SectionLabel, SplitWords } from '@/features/site';
import { pinProgress } from '@/features/site/motion-math';
import { AMENITIES, src, srcSet, type Photo } from './media';
import { AMENITY_TOURS, type AmenityKey } from './tour';
import { useTour } from './useTour';

/** Desktop gets the pinned, scroll-driven gallery; phones, tablets and reduced motion keep the swipe track. */
const PIN_MQ = '(min-width: 1024px) and (min-height: 620px)';

/**
 * Home "Amenities" on deep night. On large screens the section pins and the gallery glides sideways as the
 * visitor scrolls down (each photo drifting slightly against it for depth); elsewhere it is a snap-scrolling track.
 */
export function AmenitiesSection() {
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(PIN_MQ);
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPinned(mq.matches && !rm.matches);
    update();
    mq.addEventListener('change', update);
    rm.addEventListener('change', update);
    return () => {
      mq.removeEventListener('change', update);
      rm.removeEventListener('change', update);
    };
  }, []);

  return pinned ? <PinnedGallery /> : <SwipeGallery />;
}

function Heading({ className = '' }: { className?: string }) {
  const th = useTranslations('home');
  return (
    <div className={className}>
      <SectionLabel index="05" tone="light">
        {th('amenitiesEyebrow')}
      </SectionLabel>
      <SplitWords as="h2" text={th('amenitiesTitle')} className="mt-5 block font-display text-[clamp(2.6rem,5.2vw,4.8rem)] font-light leading-[1.02]" />
      <p className="reveal mt-6 max-w-md text-ivory/65">{th('amenitiesBody')}</p>
    </div>
  );
}

function Card({ p, i, onTour, imgRef }: { p: Photo; i: number; onTour: (key: AmenityKey) => void; imgRef?: (el: HTMLDivElement | null) => void }) {
  const t = useTranslations('residence');
  const key = p.key in AMENITY_TOURS ? (p.key as AmenityKey) : null;
  return (
    <figure className="group">
      <div className="relative aspect-[4/5] overflow-hidden rounded-[20px] bg-night-soft">
        {/* Overscanned sideways only when the pinned gallery drifts it */}
        <div ref={imgRef} className={`absolute inset-y-0 ${imgRef ? '-inset-x-[9%]' : 'inset-x-0'}`}>
          <img
            src={src(p, 800)}
            srcSet={srcSet(p)}
            sizes="(min-width: 1280px) 420px, (min-width: 1024px) 32vw, (min-width: 640px) 46vw, 78vw"
            alt={t(`photo.${p.key}`)}
            loading="lazy"
            className="h-full w-full object-cover transition duration-[1400ms] ease-luxe group-hover:scale-[1.04]"
          />
        </div>
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-night/50 to-transparent" />
        {key && (
          <button
            type="button"
            onClick={() => onTour(key)}
            className="absolute inset-x-4 bottom-4 flex items-center justify-between rounded-pill bg-ivory/90 px-4 py-2.5 text-[11px] uppercase tracking-[0.18em] text-night backdrop-blur-md transition hover:bg-ivory rtl:tracking-normal"
          >
            {t('tour.open')}
            <span aria-hidden className="rtl:rotate-180">→</span>
          </button>
        )}
      </div>
      <figcaption className="mt-5">
        <p className="flex items-baseline gap-3">
          <span className="font-display text-sm tabular-nums text-champagne">{String(i + 1).padStart(2, '0')}</span>
          <span className="font-display text-2xl font-light">{t(`amenity.${p.key}.title`)}</span>
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ivory/60">{t(`amenity.${p.key}.body`)}</p>
      </figcaption>
    </figure>
  );
}

function Arrows({ onStep }: { onStep: (dir: 1 | -1) => void }) {
  const t = useTranslations('residence');
  return (
    <div className="flex shrink-0 gap-2">
      {([-1, 1] as const).map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onStep(d)}
          aria-label={t(d === 1 ? 'next' : 'prev')}
          className="grid h-11 w-11 place-items-center rounded-full border border-white/25 text-lg transition hover:border-champagne hover:text-champagne"
        >
          <span className={d === 1 ? 'rtl:rotate-180' : 'rotate-180 rtl:rotate-0'}>→</span>
        </button>
      ))}
    </div>
  );
}

function SwipeGallery() {
  const track = useRef<HTMLUListElement>(null);
  const tour = useTour();
  const scroll = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl';
    el.scrollBy({ left: dir * (rtl ? -1 : 1) * el.clientWidth * 0.8, behavior: 'smooth' });
  };

  return (
    <section id="amenities" className="grain overflow-hidden bg-night py-24 text-ivory md:py-32">
      <div className="relative z-[2] mx-auto max-w-7xl px-5 md:px-8">
        <div className="flex items-end justify-between gap-6">
          <Heading />
          <div className="hidden md:block">
            <Arrows onStep={scroll} />
          </div>
        </div>
      </div>
      <ul
        ref={track}
        className="reveal relative z-[2] mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto track-gutter scroll-smooth pb-4 [scrollbar-width:none] md:gap-6 [&::-webkit-scrollbar]:hidden"
      >
        {AMENITIES.map((p, i) => (
          <li key={p.key} className="w-[78vw] shrink-0 snap-start sm:w-[46vw] lg:w-[30vw] xl:w-[25rem]">
            <Card p={p} i={i} onTour={(key) => tour.open({ kind: 'amenity', key })} />
          </li>
        ))}
      </ul>
      {tour.overlay}
    </section>
  );
}

function PinnedGallery() {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLUListElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const count = useRef<HTMLSpanElement>(null);
  const imgs = useRef<(HTMLDivElement | null)[]>([]);
  const step = useRef(0);
  const tour = useTour();
  const n = AMENITIES.length;

  useEffect(() => {
    const sec = section.current;
    const tr = track.current;
    if (!sec || !tr) return;
    let distance = 0;
    let raf = 0;
    let rtl = false;
    let cards: HTMLElement[] = [];

    const update = () => {
      raf = 0;
      const vw = window.innerWidth;
      const p = pinProgress(sec.getBoundingClientRect().top, sec.offsetHeight, window.innerHeight);
      const x = (rtl ? 1 : -1) * p * distance;
      tr.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      if (bar.current) bar.current.style.transform = `scaleX(${p.toFixed(4)})`;
      if (count.current) count.current.textContent = String(Math.min(n, 1 + Math.round(p * (n - 1)))).padStart(2, '0');
      // Each photo drifts against the glide in proportion to its distance from the screen centre.
      cards.forEach((card, i) => {
        const img = imgs.current[i];
        if (!img) return;
        const centre = tr.offsetLeft + x + card.offsetLeft + card.offsetWidth / 2;
        const off = Math.max(-1.2, Math.min(1.2, (centre - vw / 2) / vw)); // ≤ 8.4% < the 9% overscan
        img.style.transform = `translate3d(${(off * -7).toFixed(2)}%, 0, 0)`;
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const measure = () => {
      rtl = getComputedStyle(tr).direction === 'rtl';
      cards = Array.from(tr.querySelectorAll<HTMLElement>('[data-card]'));
      distance = Math.max(0, tr.scrollWidth - window.innerWidth);
      sec.style.height = `${window.innerHeight + distance}px`;
      step.current = cards[1] && cards[0] ? Math.abs(cards[1].offsetLeft - cards[0].offsetLeft) : 400;
      update();
    };

    // Keyboard: tabbing onto a card that is off-screen scrolls the page to where the glide shows it (the stage is
    // overflow: clip, so the browser can't scroll it sideways itself and knock the cards out of step).
    const onFocus = (e: FocusEvent) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('li');
      if (!item || !distance) return;
      const x = window.innerWidth / 2 - tr.offsetLeft - item.offsetLeft - item.offsetWidth / 2;
      const p = Math.min(1, Math.max(0, (rtl ? x : -x) / distance));
      const top = sec.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + p * (sec.offsetHeight - window.innerHeight) });
    };

    measure();
    void document.fonts?.ready.then(measure);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', measure);
    tr.addEventListener('focusin', onFocus);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', measure);
      tr.removeEventListener('focusin', onFocus);
      sec.style.height = '';
    };
  }, [n]);

  // The arrows move one card along by scrolling the page (the glide follows the scroll).
  const onStep = (dir: 1 | -1) => window.scrollBy({ top: dir * step.current, behavior: 'smooth' });

  return (
    <section ref={section} id="amenities" className="grain relative bg-night text-ivory">
      <div className="pin-stage sticky top-0 flex h-[100svh] flex-col justify-center pt-24">
        <ul ref={track} className="relative z-[2] flex w-max items-center gap-8 ps-[max(2rem,calc((100vw-80rem)/2+2rem))] pe-[12vw] xl:gap-10">
          <li className="w-[min(30rem,34vw)] shrink-0 pe-6">
            <Heading />
          </li>
          {AMENITIES.map((p, i) => (
            <li key={p.key} data-card className="w-[min(25rem,calc((100svh-390px)*0.8))] shrink-0">
              <Card
                p={p}
                i={i}
                onTour={(key) => tour.open({ kind: 'amenity', key })}
                imgRef={(el) => {
                  imgs.current[i] = el;
                }}
              />
            </li>
          ))}
        </ul>

        {/* Progress: counter, hairline and arrows stay put while the gallery moves */}
        <div className="relative z-[2] mx-auto mt-10 flex w-full max-w-7xl items-center gap-6 px-8">
          <p className="font-display text-sm tabular-nums text-ivory/60">
            <span ref={count} className="text-champagne">
              01
            </span>{' '}
            / {String(n).padStart(2, '0')}
          </p>
          <span className="relative h-px flex-1 bg-white/15">
            <span ref={bar} className="absolute inset-0 origin-left bg-champagne rtl:origin-right" style={{ transform: 'scaleX(0)' }} />
          </span>
          <Arrows onStep={onStep} />
        </div>
      </div>
      {tour.overlay}
    </section>
  );
}
