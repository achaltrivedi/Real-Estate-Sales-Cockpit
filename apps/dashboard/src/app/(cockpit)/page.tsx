import { LeadSource, LeadStage } from '@gsc/contracts';
import { Card, formatDuration, formatNumber } from '@gsc/ui';
import { ApiDown } from '@/components/ApiDown';
import { FunnelChart } from '@/features/funnel/FunnelChart';
import { qualifiedShare } from '@/features/funnel/metrics';
import { LeadTable } from '@/features/leads/LeadTable';
import { api } from '@/lib/api';
import { formatPercent } from '@/lib/format';
import { getPrefs } from '@/lib/prefs';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

export default async function Overview({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; source?: string; scope?: string }>;
}) {
  const { t, locale, agentId } = await getPrefs();
  const sp = await searchParams;
  const stage = LeadStage.safeParse(sp.stage).data;
  const source = LeadSource.safeParse(sp.source).data;
  // An agent sees "my leads" by default; the founder (no agent picked) sees everyone.
  const scope = agentId && sp.scope !== 'all' ? 'mine' : 'all';
  const now = Date.now();

  const data = await Promise.all([
    api('listLeads', {
      query: { stage, source, assignedToId: scope === 'mine' ? agentId : undefined },
    }),
    api('listLeads'),
    api('getFunnel'),
    api('listViewings', {
      query: {
        status: 'booked',
        from: new Date(now).toISOString(),
        to: new Date(now + 7 * DAY).toISOString(),
        salespersonId: scope === 'mine' ? agentId : undefined,
      },
    }),
    api('listSalespeople'),
  ]).catch((error: unknown) => ({ error }));

  if ('error' in data) return <ApiDown error={data.error} t={t} />;
  const [{ leads }, { leads: allLeads }, funnel, { viewings }, { salespeople }] = data;
  const agentNames = Object.fromEntries(salespeople.map((s) => [s.id, s.name]));
  const share = qualifiedShare(allLeads);

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="sm:col-span-2 lg:col-span-1">
          <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            {t.kpi.medianFirstResponse}
          </p>
          <p className="mt-2 font-display text-4xl text-brand">
            <bdi dir="ltr">
              {funnel.medianFirstResponseMs === null
                ? '—'
                : formatDuration(funnel.medianFirstResponseMs)}
            </bdi>
          </p>
          <p className="mt-1 text-xs text-ink-muted">{t.kpi.medianHint}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            {t.kpi.leads}
          </p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">
            {formatNumber(allLeads.length, locale)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            {t.kpi.qualifiedRate}
          </p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">
            {share === null ? '—' : formatPercent(share, locale)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">{t.kpi.ofLeads}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            {t.kpi.upcomingVisits}
          </p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">
            {formatNumber(viewings.length, locale)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">{t.kpi.next7}</p>
        </Card>
      </div>

      <Card>
        <FunnelChart funnel={funnel} t={t} locale={locale} />
      </Card>

      <LeadTable
        leads={leads}
        agentNames={agentNames}
        t={t}
        locale={locale}
        agentId={agentId}
        scope={scope}
      />
    </main>
  );
}
