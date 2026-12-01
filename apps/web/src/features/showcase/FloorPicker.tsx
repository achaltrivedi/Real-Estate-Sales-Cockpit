'use client';

import type { Unit } from '@gsc/contracts';
import { formatAed } from '@gsc/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';

export interface FloorFocus {
  building: string;
  floor: number;
}

interface FloorInfo {
  floor: number;
  units: Unit[];
  available: Unit[];
}

/** Every residential floor of one tower, top first, with its homes. Pure: unit-tested. */
export function floorsOf(units: Unit[], building: string): FloorInfo[] {
  const by = new Map<number, Unit[]>();
  for (const u of units) {
    if (u.building !== building) continue;
    const list = by.get(u.floor) ?? [];
    list.push(u);
    by.set(u.floor, list);
  }
  return [...by.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([floor, list]) => ({ floor, units: list, available: list.filter((u) => u.availability === 'available') }));
}

/** The home to open for a floor: the most affordable available one, else the first on the floor. */
export function homeForFloor(units: Unit[], focus: FloorFocus): Unit | undefined {
  const list = units.filter((u) => u.building === focus.building && u.floor === focus.floor);
  const open = list.filter((u) => u.availability === 'available').sort((a, b) => a.priceAed - b.priceAed);
  return open[0] ?? list.sort((a, b) => a.code.localeCompare(b.code))[0];
}

/**
 * "Pick your floor": a tower switch, a vertical rail with one tick per floor (drag or hover along it, or use the
 * arrow keys) and a card with that floor's availability. The chosen floor lights up in the 3D model.
 */
export function FloorPicker({
  units,
  buildings,
  focus,
  onFocus,
  onOpen,
  compact = false,
}: {
  units: Unit[];
  buildings: string[];
  focus: FloorFocus | null;
  onFocus: (f: FloorFocus) => void;
  onOpen: (f: FloorFocus) => void;
  /** Rail only (phones). */
  compact?: boolean;
}) {
  const t = useTranslations('experience');
  const tu = useTranslations('units');
  const locale = useLocale();
  const building = focus?.building ?? buildings[0] ?? 'T1';
  const floors = useMemo(() => floorsOf(units, building), [units, building]);
  const rail = useRef<HTMLDivElement>(null);
  const current = floors.find((f) => f.floor === focus?.floor) ?? null;
  const shown = current ?? floors[0];

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = rail.current?.getBoundingClientRect();
    if (!r || floors.length === 0) return;
    const k = Math.min(floors.length - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * floors.length)));
    const f = floors[k]!.floor;
    if (f !== focus?.floor || building !== focus?.building) onFocus({ building, floor: f });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = Math.max(0, floors.findIndex((f) => f.floor === shown?.floor));
    const next = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? floors.length - 1 : null;
    if (next === null) {
      if ((e.key === 'Enter' || e.key === ' ') && shown) {
        e.preventDefault();
        onOpen({ building, floor: shown.floor });
      }
      return;
    }
    e.preventDefault();
    const f = floors[Math.min(floors.length - 1, Math.max(0, next))];
    if (f) onFocus({ building, floor: f.floor });
  };

  const types = shown ? [...new Set(shown.units.map((u) => u.type))] : [];
  const from = shown?.available.length ? Math.min(...shown.available.map((u) => u.priceAed)) : null;

  const railEl = (
    <div
      ref={rail}
      role="slider"
      tabIndex={0}
      aria-label={t('pickFloor')}
      aria-orientation="vertical"
      aria-valuemin={floors[floors.length - 1]?.floor}
      aria-valuemax={floors[0]?.floor}
      aria-valuenow={shown?.floor}
      aria-valuetext={shown ? t('floorN', { n: shown.floor }) : undefined}
      onPointerMove={pick}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onKeyDown={onKey}
      className="relative flex h-full w-7 shrink-0 cursor-ns-resize touch-none flex-col rounded-full py-1 outline-none focus-visible:ring-2 focus-visible:ring-champagne/70"
    >
      <span className="absolute inset-y-1 start-1/2 w-px -translate-x-1/2 bg-ivory/20 rtl:translate-x-1/2" />
      {floors.map((f) => {
        const on = f.floor === focus?.floor && building === focus?.building;
        return (
          <span key={f.floor} className="relative flex min-h-0 flex-1 items-center justify-center">
            <span
              className={`block rounded-full transition-all duration-300 ${
                on ? 'h-[3px] w-6 bg-champagne shadow-[0_0_10px_2px_rgba(231,188,106,0.65)]' : f.available.length ? 'h-px w-3 bg-ivory/60' : 'h-px w-2 bg-ivory/25'
              }`}
            />
          </span>
        );
      })}
    </div>
  );

  if (compact) {
    return (
      <div className="flex h-[min(46vh,360px)] items-stretch gap-2 rounded-[18px] bg-night/55 p-2 backdrop-blur-md">
        {railEl}
        {shown && focus && <span className="self-center font-display text-lg leading-none text-ivory">{shown.floor}</span>}
      </div>
    );
  }

  return (
    <div className="flex w-[264px] gap-4 rounded-[20px] bg-night/55 p-4 text-ivory shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/10 backdrop-blur-xl">
      <div className="h-[min(40vh,300px)]">{railEl}</div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="eyebrow text-champagne">{t('pickFloor')}</p>
        {buildings.length > 1 && (
          <div className="mt-3 flex rounded-pill bg-white/10 p-0.5 text-[10px] uppercase tracking-[0.16em] rtl:tracking-normal">
            {buildings.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  const top = floorsOf(units, b)[Math.floor(floorsOf(units, b).length / 2)];
                  if (top) onFocus({ building: b, floor: top.floor });
                }}
                aria-pressed={b === building}
                className={`flex-1 rounded-pill px-2 py-1.5 transition ${b === building ? 'bg-ivory text-night' : 'text-ivory/70 hover:text-ivory'}`}
              >
                {t(`towers.${b}` as 'towers.T1')}
              </button>
            ))}
          </div>
        )}
        <p className="mt-5 font-display text-[2.6rem] font-light leading-none">
          <span className="text-ivory/45">{tu('floor')} </span>
          {shown?.floor}
        </p>
        {shown && (
          <>
            <p className="mt-3 text-sm text-ivory/80">
              {shown.available.length
                ? t('homesAvailable', { available: shown.available.length, total: shown.units.length })
                : t('noneAvailable', { total: shown.units.length })}
            </p>
            <p className="mt-1 text-xs text-ivory/55">{types.map((ty) => tu(`type.${ty}`)).join(' · ')}</p>
            {from !== null && <p className="mt-1 text-xs text-champagne-light">{t('from', { price: formatAed(from, locale) })}</p>}
            <button
              type="button"
              onClick={() => onOpen({ building, floor: shown.floor })}
              className="mt-auto rounded-pill bg-ivory px-4 py-2.5 text-[10px] uppercase tracking-[0.16em] text-night transition hover:bg-champagne-light rtl:tracking-normal"
            >
              {t('openFloor', { n: shown.floor })} →
            </button>
          </>
        )}
        {!focus && <p className="mt-2 text-[11px] text-ivory/45">{t('pickFloorHint')}</p>}
      </div>
    </div>
  );
}
