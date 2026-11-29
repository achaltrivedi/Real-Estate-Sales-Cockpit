import type { FunnelBucket, Lead } from '@gsc/contracts';

export interface FunnelStep {
  bucket: FunnelBucket;
  count: number;
  /** Share of the first step (bar length). */
  ofTotal: number;
  /** Conversion from the previous step; null for the first step or when the previous is empty. */
  ofPrevious: number | null;
}

export function funnelSteps(buckets: { bucket: FunnelBucket; count: number }[]): FunnelStep[] {
  const total = buckets[0]?.count ?? 0;
  return buckets.map((b, i) => {
    const prev = i > 0 ? buckets[i - 1]!.count : 0;
    return {
      bucket: b.bucket,
      count: b.count,
      ofTotal: total > 0 ? b.count / total : 0,
      ofPrevious: i === 0 || prev === 0 ? null : b.count / prev,
    };
  });
}

/** Leads that reached `qualified` or beyond (lost leads are excluded: we don't know how far they got). */
export function qualifiedShare(leads: Lead[]): number | null {
  if (!leads.length) return null;
  const reached = leads.filter((l) =>
    ['qualified', 'viewing_booked', 'viewed', 'reserved'].includes(l.stage),
  ).length;
  return reached / leads.length;
}
