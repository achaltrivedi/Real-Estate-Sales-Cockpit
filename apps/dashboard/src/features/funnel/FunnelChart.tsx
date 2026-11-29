import type { FunnelResponse, Locale } from '@gsc/contracts';
import { formatNumber } from '@gsc/ui';
import { formatPercent } from '@/lib/format';
import type { Dict } from '@/lib/i18n';
import { funnelSteps } from './metrics';

/**
 * Lead → qualified → site visit → reserved as horizontal bars (one series, one hue). Length = share
 * of all leads; the label carries the count and the step-to-step conversion. Bars grow from the
 * reading start, so the chart mirrors correctly in Arabic. A hidden table serves screen readers.
 */
export function FunnelChart({
  funnel,
  t,
  locale,
}: {
  funnel: FunnelResponse;
  t: Dict;
  locale: Locale;
}) {
  const steps = funnelSteps(funnel.buckets);
  return (
    <figure>
      <figcaption className="mb-4 text-sm font-semibold text-ink">{t.funnel.title}</figcaption>
      <ol className="space-y-3" aria-hidden>
        {steps.map((s) => (
          <li
            key={s.bucket}
            className="group relative grid grid-cols-[8.5rem_1fr] items-center gap-3"
          >
            <span className="truncate text-sm text-ink-soft">{t.bucket[s.bucket]}</span>
            <div className="flex items-center gap-3">
              <div className="h-5 flex-1 rounded-e bg-sand-deep/40">
                <div
                  className="h-5 rounded-e bg-brand transition-[width] duration-500 ease-luxe group-hover:bg-brand-dark"
                  style={{ width: `${Math.max(s.ofTotal * 100, s.count > 0 ? 1.5 : 0)}%` }}
                />
              </div>
              <span
                dir="ltr"
                className="inline-flex w-24 shrink-0 justify-end gap-1.5 text-sm tabular-nums"
              >
                <span className="font-semibold text-ink">{formatNumber(s.count, locale)}</span>
                {s.ofPrevious !== null && (
                  <span className="text-ink-muted">{formatPercent(s.ofPrevious, locale)}</span>
                )}
              </span>
            </div>
            {/* Hover detail */}
            <span className="pointer-events-none absolute -top-8 start-36 z-10 hidden whitespace-nowrap rounded-md bg-ink px-2.5 py-1 text-xs text-white shadow group-hover:block">
              {t.bucket[s.bucket]}: {formatNumber(s.count, locale)}
              {s.ofPrevious !== null &&
                ` · ${formatPercent(s.ofPrevious, locale)} ${t.funnel.ofPrevious}`}
            </span>
          </li>
        ))}
      </ol>
      <table className="sr-only">
        <caption>{t.funnel.table}</caption>
        <thead>
          <tr>
            <th>{t.funnel.step}</th>
            <th>{t.funnel.count}</th>
            <th>{t.funnel.conversion}</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((s) => (
            <tr key={s.bucket}>
              <td>{t.bucket[s.bucket]}</td>
              <td>{s.count}</td>
              <td>{s.ofPrevious === null ? '—' : formatPercent(s.ofPrevious, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
