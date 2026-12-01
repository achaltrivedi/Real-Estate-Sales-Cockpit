'use client';

import { formatAed, formatNumber } from '@gsc/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useChat } from '@/features/chat-widget';
import { inventoryStats } from '@/features/explorer';
import { AmenitiesSection, ARRIVAL, FACADE, type Photo, ResidencesShowcase, src, srcSet } from '@/features/residence';
import { CountUp, Marquee, Monogram, ScrollWords, Seal, SectionLabel, SplitWords, useReveal, useScrollFx } from '@/features/site';
import { useInventory } from '@/lib/use-inventory';
import { CinematicHero } from './CinematicHero';
import { Experience3D } from './Experience3D';
import { RiseSequence } from './RiseSequence';
import { planSplit, residenceSummary } from './residences';

/**
 * Home: cinematic arrival → the address → watch it rise → the model in 3D → residences → amenities →
 * ownership → private viewing. Sections are numbered like chapters of a brochure.
 */
export function HomeView() {
  const t = useTranslations('home');
  const tu = useTranslations('units');
  const locale = useLocale();
  const inv = useInventory();
  const chat = useChat();
  const units = inv.status === 'ready' ? inv.data.units : [];
  const stats = useMemo(() => inventoryStats(units), [units]);
  const residences = useMemo(() => residenceSummary(units), [units]);
  useReveal([inv.status]);
  useScrollFx([inv.status]);

  const project = inv.status === 'ready' ? inv.data.project : null;
  const plans = inv.status === 'ready' ? inv.data.paymentPlans : [];
  const num = (n: number) => formatNumber(n, locale);

  return (
    <main>
      <CinematicHero eyebrow={locale === 'en' ? project?.location : undefined} />

      {/* 01 · The address: a manifesto that lights up as it is read, the numbers, and an editorial photo pair */}
      <section className="relative overflow-x-clip">
        <div className="mx-auto max-w-7xl px-5 pb-20 pt-28 md:px-8 md:pb-28 md:pt-44">
          <SectionLabel index="01">{t('introEyebrow')}</SectionLabel>
          <ScrollWords text={t('introStatement')} className="mt-8 max-w-[22ch] font-display text-[clamp(2.1rem,5.2vw,4.9rem)] font-light leading-[1.08] text-night md:mt-10" />

          <dl className="mt-20 grid grid-cols-2 border-t border-night/10 md:mt-28 md:grid-cols-4">
            <Stat label={t('from')} delay={0}>
              {stats.fromPriceAed ? <CountUp value={stats.fromPriceAed} format={(n) => formatAed(n, locale)} /> : '—'}
            </Stat>
            <Stat label={t('available')} delay={90}>
              {inv.status === 'ready' ? (
                <>
                  <CountUp value={stats.available} format={num} />
                  <span className="text-night/35"> / </span>
                  <CountUp value={stats.total} format={num} />
                </>
              ) : (
                '—'
              )}
            </Stat>
            <Stat label={t('handoverLabel')} delay={180}>
              {project?.handoverDate ?? '—'}
            </Stat>
            <Stat label={t('types')} delay={270}>
              {stats.types.length ? `${tu('typeShort.studio')} – ${tu('typeShort.penthouse')}` : '—'}
            </Stat>
          </dl>
          {inv.status === 'error' && <p className="mt-8 text-sm text-ink-muted">{t('apiDown')}</p>}

          <div className="relative mt-20 grid gap-6 md:mt-32 md:grid-cols-12 md:gap-8">
            <Figure photo={ARRIVAL} caption={t('arrivalCaption')} className="md:col-span-7" frame="aspect-[16/11]" sizes="(min-width: 768px) 58vw, 100vw" speed={0.06} />
            <Figure photo={FACADE} caption={t('facadeCaption')} className="md:col-span-4 md:col-start-9 md:mt-40" frame="aspect-[4/5]" sizes="(min-width: 768px) 33vw, 100vw" speed={0.12} />
            {/* Brand seal pinned to the arrival photo's corner */}
            <Seal
              text="Azure Crest  ✦  Waterfront residences  ✦  "
              className="pointer-events-none absolute -top-[4.5rem] start-[calc(58.333%-4.5rem)] hidden h-36 w-36 rounded-full bg-ivory text-champagne-dark shadow-[0_10px_40px_-18px_rgba(11,21,32,0.5)] md:block"
            >
              <Monogram className="h-10 w-10 text-champagne-dark" />
            </Seal>
          </div>
        </div>

        <div className="border-y border-night/10 py-6 md:py-9">
          <Marquee items={t.raw('marquee') as string[]} className="font-display text-[clamp(2.6rem,7vw,6.5rem)] font-light leading-none text-night [--stroke:rgba(11,21,32,0.55)]" />
        </div>
      </section>

      <RiseSequence />

      <Experience3D units={units} />

      {/* 04 · Residences */}
      <section className="relative overflow-x-clip">
        <div className="mx-auto max-w-7xl px-5 py-24 md:px-8 md:py-36">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionLabel index="04">{t('residencesEyebrow')}</SectionLabel>
              <SplitWords as="h2" text={t('residencesTitle')} className="mt-5 block max-w-3xl font-display text-[clamp(2.6rem,5.6vw,5rem)] font-light leading-[1.02] text-night" />
            </div>
            <Link href="/explorer" className="reveal btn-ghost-dark">
              {t('cta')}
            </Link>
          </div>
          <ResidencesShowcase residences={residences} units={units} />
        </div>
      </section>

      <AmenitiesSection />

      {/* 06 · Ownership */}
      <section className="relative overflow-hidden bg-ivory-deep">
        <div aria-hidden className="pointer-events-none absolute -end-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(closest-side,rgba(184,151,106,0.22),transparent)]" />
        <div className="relative mx-auto grid max-w-7xl gap-14 px-5 py-24 md:grid-cols-[1fr_1.25fr] md:px-8 md:py-36">
          <div>
            <SectionLabel index="06">{t('plansEyebrow')}</SectionLabel>
            <SplitWords as="h2" text={t('plansTitle')} className="mt-5 block font-display text-[clamp(2.6rem,5.6vw,5rem)] font-light leading-[1.02] text-night" />
            <p className="reveal mt-6 max-w-md text-ink-soft">{t('plansBody')}</p>
            <Link href="/calculator" className="reveal btn-luxe mt-10">
              {t('calculator')}
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {plans.map((p, i) => {
              const [pre, post] = planSplit(p);
              return (
                <div key={p.id} className="reveal" style={{ transitionDelay: `${i * 90}ms` }}>
                <article className="h-full rounded-[22px] bg-ivory p-7 ring-1 ring-night/5 transition duration-700 ease-luxe hover:-translate-y-1 hover:shadow-[0_24px_60px_-30px_rgba(11,21,32,0.45)] hover:ring-champagne/50 md:p-8">
                  <p className="font-display text-[clamp(3.4rem,6vw,4.6rem)] font-light leading-none text-night">
                    <CountUp value={pre} format={String} />
                    <span className="mx-1 text-champagne">/</span>
                    <CountUp value={post} format={String} />
                  </p>
                  {/* The split, drawn: paid before handover in champagne, after in night. */}
                  <div className="plan-bar mt-7 flex h-1.5 overflow-hidden rounded-pill bg-night/10" style={{ '--pre': `${pre}%` } as CSSProperties}>
                    <span className="block h-full bg-champagne" />
                  </div>
                  <div className="mt-2 flex justify-between text-[10px] uppercase tracking-[0.14em] text-ink-muted rtl:tracking-normal">
                    <span>{t('plansBefore')}</span>
                    <span>{t('plansAfter')}</span>
                  </div>
                  <p className="mt-6 text-sm text-night">{locale === 'ar' ? p.nameAr : p.name}</p>
                  <p className="mt-1 text-xs text-ink-muted">{t('planMilestones', { count: p.milestones.length })}</p>
                </article>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 07 · Private viewing: the sky terrace at sunset, drifting behind the invitation */}
      <section className="grain relative isolate overflow-hidden bg-night text-ivory">
        <div aria-hidden className="absolute inset-0 -z-10">
          <div data-parallax="0.18" data-cap="0.1" className="absolute inset-x-0 -bottom-[12%] -top-[12%]">
            {['C-view.webp', 'C-terrace.webp'].map((f) => (
              <picture key={f}>
                <source media="(max-aspect-ratio: 1/1)" srcSet={`/cinematic/portrait/${f}`} />
                <img src={`/cinematic/landscape/${f}`} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
              </picture>
            ))}
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-night/80 via-night/45 to-night/85" />
        </div>
        <div className="relative z-[2] mx-auto flex min-h-[88svh] max-w-5xl flex-col items-center justify-center px-5 py-32 text-center md:px-8">
          <SectionLabel index="07" tone="light">
            {t('closingEyebrow')}
          </SectionLabel>
          <SplitWords as="h2" text={t('closingTitle')} className="mt-7 block font-display text-[clamp(2.8rem,7vw,6.4rem)] font-light leading-[1.0]" stagger={90} />
          <p className="reveal mt-8 max-w-xl text-ivory/75 md:text-lg">{t('closingBody')}</p>
          <div className="reveal mt-12 flex flex-wrap justify-center gap-3" style={{ transitionDelay: '200ms' }}>
            <button type="button" onClick={() => chat.open()} className="btn-luxe">
              {t('closingBook')}
            </button>
            <Link href="/explorer" className="btn-ghost-light">
              {t('cta')}
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, children, delay }: { label: string; children: ReactNode; delay: number }) {
  return (
    <div className="reveal border-night/10 pt-8 odd:pe-4 md:border-s md:px-6 md:pt-10 md:first:border-s-0 md:first:ps-0" style={{ transitionDelay: `${delay}ms` }}>
      <dt className="eyebrow text-ink-muted">{label}</dt>
      <dd className="mt-3 font-display text-[clamp(1.6rem,2.6vw,2.4rem)] font-light text-night">{children}</dd>
    </div>
  );
}

/** Photo that unveils through an opening mask, then drifts gently against the scroll (overscanned frame). */
function Figure({ photo, caption, className, frame, sizes, speed }: { photo: Photo; caption: string; className: string; frame: string; sizes: string; speed: number }) {
  return (
    <figure className={className}>
      <div className={`reveal-img relative overflow-hidden rounded-[22px] bg-ivory-deep ${frame}`}>
        <div data-parallax={speed} className="absolute inset-x-0 -bottom-[8%] -top-[8%]">
          <img src={src(photo)} srcSet={srcSet(photo)} sizes={sizes} alt={caption} loading="lazy" className="h-full w-full object-cover" />
        </div>
      </div>
      <figcaption className="reveal mt-4 flex items-baseline gap-3 text-sm text-ink-muted">
        <span aria-hidden className="h-px w-6 shrink-0 translate-y-[-3px] bg-champagne" />
        {caption}
      </figcaption>
    </figure>
  );
}
