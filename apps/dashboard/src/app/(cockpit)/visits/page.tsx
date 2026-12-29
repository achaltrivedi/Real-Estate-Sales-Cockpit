import type { Viewing } from '@gsc/contracts';
import { Card, Pill } from '@gsc/ui';
import Link from 'next/link';
import { setVisitStatus } from '@/app/actions';
import { ApiDown } from '@/components/ApiDown';
import { ActionButton } from '@/components/controls';
import { api } from '@/lib/api';
import { dubaiDayKey, formatDay, formatTime } from '@/lib/format';
import { getPrefs } from '@/lib/prefs';

export const dynamic = 'force-dynamic';

const VISIT_COLOR = {
  booked: '#7C3AED',
  done: '#16A34A',
  no_show: '#DC2626',
  cancelled: '#64748B',
} as const;
const WHEN = ['upcoming', 'past', 'all'] as const;
type When = (typeof WHEN)[number];

/** Agent view: site visits by day, with one-tap done / no-show / cancel. */
export default async function VisitsPage({
  searchParams,
}: {
  searchParams: Promise<{ when?: string; scope?: string }>;
}) {
  const { t, locale, agentId } = await getPrefs();
  const sp = await searchParams;
  const when: When = WHEN.includes(sp.when as When) ? (sp.when as When) : 'upcoming';
  const scope = agentId && sp.scope !== 'all' ? 'mine' : 'all';
  // Upcoming includes the rest of today, so a visit that started 30 min ago can still be marked.
  const startOfToday = new Date(
    `${dubaiDayKey(new Date().toISOString())}T00:00:00+04:00`,
  ).toISOString();

  const data = await Promise.all([
    api('listViewings', {
      query: {
        salespersonId: scope === 'mine' ? agentId : undefined,
        from: when === 'upcoming' ? startOfToday : undefined,
        to: when === 'past' ? startOfToday : undefined,
      },
    }),
    api('listLeads'),
    api('listSalespeople'),
    api('listUnits', { params: { id: process.env.DEFAULT_PROJECT_ID ?? 'prj_azure_crest' } }),
  ]).catch((error: unknown) => ({ error }));
  if ('error' in data) return <ApiDown error={data.error} t={t} />;

  const [{ viewings }, { leads }, { salespeople }, { units }] = data;
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const agentNames = Object.fromEntries(salespeople.map((s) => [s.id, s.name]));
  const unitCode = new Map(units.map((u) => [u.id, u.code]));
  const ordered = when === 'past' ? [...viewings].reverse() : viewings;
  const days = new Map<string, Viewing[]>();
  for (const v of ordered) {
    const k = dubaiDayKey(v.startsAt);
    days.set(k, [...(days.get(k) ?? []), v]);
  }
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ when, ...(sp.scope ? { scope: sp.scope } : {}) });
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    return `/visits?${p}`;
  };
  const tab = (active: boolean) =>
    `rounded-md px-3 py-1 ${active ? 'bg-ink text-white' : 'text-ink-soft hover:bg-ink/5'}`;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="me-auto font-display text-3xl">{t.visits.title}</h1>
        {agentId && (
          <nav className="flex rounded-lg border border-ink/15 p-0.5 text-sm">
            <Link href={qs({ scope: undefined })} className={tab(scope === 'mine')}>
              {t.leads.mine}
            </Link>
            <Link href={qs({ scope: 'all' })} className={tab(scope === 'all')}>
              {t.allAgents}
            </Link>
          </nav>
        )}
        <nav className="flex rounded-lg border border-ink/15 p-0.5 text-sm">
          {WHEN.map((w) => (
            <Link key={w} href={qs({ when: w })} className={tab(when === w)}>
              {t.visits[w]}
            </Link>
          ))}
        </nav>
      </div>

      {days.size === 0 && (
        <Card>
          <p className="text-center text-sm text-ink-muted">{t.visits.empty}</p>
        </Card>
      )}
      {[...days.entries()].map(([day, list]) => (
        <section key={day}>
          <h2 className="mb-2 text-sm font-semibold text-ink-soft">
            {formatDay(list[0]!.startsAt, locale)}
          </h2>
          <Card className="divide-y divide-ink/5 p-0">
            {list.map((v) => {
              const lead = leadById.get(v.leadId);
              return (
                <div key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                  <span className="w-14 font-semibold tabular-nums">
                    {formatTime(v.startsAt, locale)}
                  </span>
                  <div className="min-w-40 flex-1">
                    <Link href={`/leads/${v.leadId}`} className="font-medium hover:text-brand">
                      <bdi>{lead?.name ?? lead?.phone ?? v.leadId}</bdi>
                    </Link>
                    <p className="text-xs text-ink-muted">
                      {t.visitMode[v.mode]}
                      {v.unitId && ` · ${unitCode.get(v.unitId) ?? v.unitId}`}
                      {v.salespersonId && ` · ${agentNames[v.salespersonId] ?? v.salespersonId}`}
                    </p>
                  </div>
                  <Pill color={VISIT_COLOR[v.status]}>{t.visitStatus[v.status]}</Pill>
                  {v.status === 'booked' && (
                    <div className="flex flex-wrap gap-2">
                      <ActionButton
                        variant="primary"
                        action={setVisitStatus.bind(null, v.id, 'done')}
                      >
                        {t.lead.done}
                      </ActionButton>
                      <ActionButton action={setVisitStatus.bind(null, v.id, 'no_show')}>
                        {t.lead.noShow}
                      </ActionButton>
                      <ActionButton
                        variant="danger"
                        action={setVisitStatus.bind(null, v.id, 'cancelled')}
                      >
                        {t.lead.cancel}
                      </ActionButton>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        </section>
      ))}
    </main>
  );
}
