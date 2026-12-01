'use client';

import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { easeOutExpo, parallaxOffset, readProgress, splitWords } from './motion-math';

/**
 * The marketing pages' motion kit. Everything animates transform / opacity / clip-path only, scroll work is batched
 * into one rAF per frame and only touches elements near the viewport, and reduced-motion visitors get the
 * finished state with no movement.
 */

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type TextTag = 'h1' | 'h2' | 'h3' | 'p' | 'span';

/**
 * A line that rises in word by word from behind a mask once it scrolls into view (via useReveal).
 * Screen readers get the sentence once; the animated words are hidden from them.
 */
export function SplitWords({ text, as: Tag = 'span', className = '', delay = 0, stagger = 70 }: { text: string; as?: TextTag; className?: string; delay?: number; stagger?: number }) {
  const words = splitWords(text);
  return (
    <Tag className={`reveal reveal-split ${className}`}>
      <span className="sr-only">{text}</span>
      {words.map((w, i) => (
        <Fragment key={i}>
          <span className="sw" aria-hidden>
            <span style={{ transitionDelay: `${delay + i * stagger}ms` }}>{w}</span>
          </span>
          {i < words.length - 1 ? ' ' : null}
        </Fragment>
      ))}
    </Tag>
  );
}

/** A statement whose words light up one after another as it is scrolled past (progress set by useScrollFx). */
export function ScrollWords({ text, className = '' }: { text: string; className?: string }) {
  const words = splitWords(text);
  return (
    <p className={className} data-scrub style={{ '--n': words.length } as CSSProperties}>
      <span className="sr-only">{text}</span>
      {words.map((w, i) => (
        <Fragment key={i}>
          <span aria-hidden className="scrub-word" style={{ '--i': i } as CSSProperties}>
            {w}
          </span>
          {i < words.length - 1 ? ' ' : null}
        </Fragment>
      ))}
    </p>
  );
}

/** Numbered section label with a hairline that draws itself in. */
export function SectionLabel({ index, children, tone = 'dark', className = '' }: { index: string; children: ReactNode; tone?: 'dark' | 'light'; className?: string }) {
  return (
    <p className={`reveal eyebrow flex items-center gap-4 ${tone === 'dark' ? 'text-champagne-dark' : 'text-champagne'} ${className}`}>
      <span className="font-display text-sm tracking-normal tabular-nums">{index}</span>
      <span aria-hidden className="label-line h-px w-10 bg-current opacity-60" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Counts up from zero the first time it scrolls into view. The server and no-JS render show the final value,
 * and the text is written straight to the DOM during the count so React doesn't re-render 60 times a second.
 */
export function CountUp({ value, format, duration = 1800 }: { value: number; format: (n: number) => string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || done.current || value <= 0) {
      setShown(value);
      return;
    }
    if (reducedMotion() || !('IntersectionObserver' in window)) {
      done.current = true;
      setShown(value);
      return;
    }
    setShown(0);
    let raf = 0;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const t0 = performance.now();
        const step = (now: number) => {
          const k = easeOutExpo(Math.min(1, (now - t0) / duration));
          // Update the existing text node in place: replacing it (textContent) is a childList mutation, which
          // would make the reveal observer rescan the page every frame.
          const text = format(Math.round(value * k));
          if (el.firstChild?.nodeType === Node.TEXT_NODE) (el.firstChild as Text).data = text;
          else el.textContent = text;
          if (k < 1) raf = requestAnimationFrame(step);
          else {
            done.current = true;
            setShown(value);
          }
        };
        raf = requestAnimationFrame(step);
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
    // format is recreated each render; the value is what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, duration]);

  return (
    <span ref={ref} className="tabular-nums">
      {format(shown)}
    </span>
  );
}

/** Endless, slow ticker of large display words (pure CSS animation, runs on the compositor). */
export function Marquee({ items, className = '' }: { items: string[]; className?: string }) {
  const row = (copy: number) => (
    <div className="flex shrink-0 items-center" aria-hidden={copy > 0 || undefined}>
      {items.map((item, i) => (
        <Fragment key={i}>
          <span className={i % 2 ? 'text-outline' : ''}>{item}</span>
          <span aria-hidden className="mx-[0.5em] text-[0.42em] text-champagne">✦</span>
        </Fragment>
      ))}
    </div>
  );
  return (
    <div className={`marquee ${className}`}>
      <div className="marquee-track">
        {row(0)}
        {row(1)}
      </div>
    </div>
  );
}

/** Circular text seal around the monogram, slowly turning. Decorative. */
export function Seal({ text, className = '', children }: { text: string; className?: string; children?: ReactNode }) {
  const id = `seal${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <div aria-hidden className={className} dir="ltr">
      <div className="relative h-full w-full">
        <svg viewBox="0 0 200 200" className="seal-spin absolute inset-0 h-full w-full">
          <defs>
            <path id={id} d="M100,100 m-78,0 a78,78 0 1,1 156,0 a78,78 0 1,1 -156,0" />
          </defs>
          {/* Spread to exactly one turn of the r=78 circle so the seam closes cleanly. */}
          <text className="fill-current text-[12.5px] uppercase" style={{ letterSpacing: '0.3em' }}>
            <textPath href={`#${id}`} textLength={489} lengthAdjust="spacing">
              {text}
            </textPath>
          </text>
        </svg>
        <div className="absolute inset-0 grid place-items-center">{children}</div>
      </div>
    </div>
  );
}

/**
 * Drives `[data-parallax]` (translate by distance from the viewport centre; measured on the parent, so the
 * element's own movement never feeds back) and `[data-scrub]` (sets `--p`, 0..1 reading progress).
 * Re-scans when `deps` change, e.g. once inventory has loaded and more sections exist.
 */
export function useScrollFx(deps: unknown[] = []) {
  useEffect(() => {
    if (reducedMotion()) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('[data-parallax],[data-scrub]'));
    if (!els.length) return;
    const near = new Set<HTMLElement>();
    let raf = 0;

    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      // Read everything first, then write, so the frame never forces a second layout.
      const reads = Array.from(near, (el) => {
        const box = (el.dataset.parallax !== undefined ? el.parentElement ?? el : el).getBoundingClientRect();
        return [el, box.top, box.height] as const;
      });
      for (const [el, top, h] of reads) {
        if (el.dataset.parallax !== undefined) {
          const f = Number(el.dataset.parallax) || 0.1;
          el.style.translate = `0 ${parallaxOffset(top, h, vh, f, Number(el.dataset.cap) || 0.07).toFixed(1)}px`;
        } else {
          el.style.setProperty('--p', readProgress(top, h, vh).toFixed(4));
        }
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (e.isIntersecting) near.add(e.target as HTMLElement);
          else near.delete(e.target as HTMLElement);
        }
        schedule();
      },
      { rootMargin: '25% 0px' },
    );
    // Start the manifesto dimmed (it only brightens as it is read); the SSR/no-JS default is fully lit.
    for (const el of els) {
      if (el.dataset.scrub !== undefined) {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--p', readProgress(r.top, r.height, window.innerHeight).toFixed(4));
      }
      io.observe(el);
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
