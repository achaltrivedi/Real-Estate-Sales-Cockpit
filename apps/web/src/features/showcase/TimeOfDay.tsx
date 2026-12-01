'use client';

import { GOLDEN_HOUR, MAX_HOUR, MIN_HOUR, formatHour } from '@gsc/3d/time';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

export type MomentId = 'sunrise' | 'noon' | 'sunset' | 'night';
export interface Moment {
  id: MomentId;
  hour: number;
}

export const MOMENTS: Moment[] = [
  { id: 'sunrise', hour: 6.75 },
  { id: 'noon', hour: 12.5 },
  { id: 'sunset', hour: GOLDEN_HOUR },
  { id: 'night', hour: 20.75 },
];

/** Ease the clock to a new time over ~1.4 s (a click on a moment), instead of jumping. */
export function useHourTween(hour: number, setHour: (h: number) => void) {
  const raf = useRef(0);
  const live = useRef(hour);
  live.current = hour;
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (to: number) => {
    cancelAnimationFrame(raf.current);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setHour(to);
      return;
    }
    const from = live.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 1400);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      setHour(from + (to - from) * e);
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
}

/** Clock + slider: drag from sunrise to night and the model's sun, sky, water and lights follow. */
export function TimeOfDay({
  hour,
  onChange,
  className = '',
  min = MIN_HOUR,
  max = MAX_HOUR,
  moments = MOMENTS,
}: {
  hour: number;
  onChange: (h: number) => void;
  className?: string;
  min?: number;
  max?: number;
  moments?: Moment[];
}) {
  const t = useTranslations('experience.time');
  const locale = useLocale();
  const tween = useHourTween(hour, onChange);
  const pct = ((hour - min) / (max - min)) * 100;
  const night = hour >= 19.2 || hour < 6.9;
  return (
    <div className={`rounded-[18px] bg-night/60 px-4 pb-3 pt-3 text-ivory ring-1 ring-white/10 backdrop-blur-xl ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[10px] uppercase tracking-[0.18em] text-ivory/55 rtl:tracking-normal">{t('label')}</span>
        <span className="font-display text-xl tabular-nums leading-none" aria-live="polite">
          {night ? '☾' : '☀'} {formatHour(hour, locale)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={0.05}
        value={hour}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={t('label')}
        aria-valuetext={formatHour(hour, locale)}
        className="tod-range mt-3 w-full"
        style={{ ['--tod' as string]: `${pct}%` }}
      />
      <div className="mt-1.5 flex justify-between text-[10px] uppercase tracking-[0.14em] rtl:tracking-normal">
        {moments.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => tween(m.hour)}
            className={`rounded-pill px-1.5 py-0.5 transition ${Math.abs(hour - m.hour) < 0.4 ? 'text-champagne' : 'text-ivory/55 hover:text-ivory'}`}
          >
            {t(m.id)}
          </button>
        ))}
      </div>
    </div>
  );
}
