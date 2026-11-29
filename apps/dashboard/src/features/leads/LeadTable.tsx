'use client';

import type { Lead, LeadSource, LeadStage, Locale } from '@gsc/contracts';
import { LEAD_STAGES, LeadSource as LeadSourceEnum } from '@gsc/contracts';
import { Pill, formatDuration, tokens } from '@gsc/ui';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { StageSelect, selectClass } from '@/components/controls';
import { formatBudget, formatRelative } from '@/lib/format';
import type { Dict } from '@/lib/i18n';

export function LeadTable({
  leads,
  agentNames,
  t,
  locale,
  agentId,
  scope,
}: {
  leads: Lead[];
  agentNames: Record<string, string>;
  t: Dict;
  locale: Locale;
  agentId: string | undefined;
  scope: 'mine' | 'all';
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState('');

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return leads;
    return leads.filter((l) =>
      [l.name, l.phone, l.email].some((v) => v?.toLowerCase().includes(needle)),
    );
  }, [leads, q]);

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="me-auto text-lg font-semibold">
          {scope === 'mine' ? t.leads.mine : t.leads.title}
        </h2>
        {agentId && (
          <div className="flex rounded-lg border border-ink/15 p-0.5 text-sm">
            {(['mine', 'all'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setParam('scope', s === 'mine' ? '' : 'all')}
                className={`rounded-md px-3 py-1 ${scope === s ? 'bg-ink text-white' : 'text-ink-soft hover:bg-ink/5'}`}
              >
                {s === 'mine' ? t.leads.mine : t.allAgents}
              </button>
            ))}
          </div>
        )}
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.leads.search}
          aria-label={t.leads.search}
          className={`${selectClass} w-48`}
        />
        <select
          aria-label={t.leads.stage}
          className={selectClass}
          value={params.get('stage') ?? ''}
          onChange={(e) => setParam('stage', e.target.value)}
        >
          <option value="">
            {t.leads.stage}: {t.leads.any}
          </option>
          {LEAD_STAGES.map((s) => (
            <option key={s} value={s}>
              {t.stage[s]}
            </option>
          ))}
        </select>
        <select
          aria-label={t.leads.source}
          className={selectClass}
          value={params.get('source') ?? ''}
          onChange={(e) => setParam('source', e.target.value)}
        >
          <option value="">
            {t.leads.source}: {t.leads.any}
          </option>
          {LeadSourceEnum.options.map((s: LeadSource) => (
            <option key={s} value={s}>
              {t.source[s]}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-card bg-white shadow-sm ring-1 ring-ink/5">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="bg-sand/60 text-start text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t.leads.lead}</th>
              <th className="px-3 py-3 text-start font-medium">{t.leads.stage}</th>
              <th className="px-3 py-3 text-start font-medium">{t.leads.wants}</th>
              <th className="px-3 py-3 text-end font-medium">{t.leads.score}</th>
              <th className="px-3 py-3 text-start font-medium">{t.leads.agent}</th>
              <th className="px-3 py-3 text-end font-medium">{t.leads.firstResponse}</th>
              <th className="px-4 py-3 text-end font-medium">{t.leads.created}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const q8n = l.qualification;
              const wants = [
                q8n.unitType && t.unitType[q8n.unitType],
                formatBudget(q8n.budgetMinAed, q8n.budgetMaxAed, locale),
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <tr key={l.id} className="border-t border-ink/5 hover:bg-sand/30">
                  <td className="px-4 py-3">
                    <Link href={`/leads/${l.id}`} className="font-medium text-ink hover:text-brand">
                      <bdi>{l.name ?? l.phone ?? l.id}</bdi>
                    </Link>
                    <div className="text-xs text-ink-muted">
                      {t.source[l.source]} · {l.locale.toUpperCase()}
                      {l.name && l.phone && (
                        <>
                          {' · '}
                          <bdi dir="ltr">{l.phone}</bdi>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <Pill color={tokens.colors.stage[l.stage]}>{t.stage[l.stage]}</Pill>
                      <StageSelect
                        leadId={l.id}
                        stage={l.stage as LeadStage}
                        labels={t.stage}
                        ariaLabel={t.leads.changeStage}
                      />
                    </div>
                  </td>
                  <td className="px-3 py-3 text-ink-soft">{wants || '—'}</td>
                  <td className="px-3 py-3 text-end tabular-nums">{q8n.score}</td>
                  <td className="px-3 py-3 text-ink-soft">
                    {l.assignedToId ? (
                      (agentNames[l.assignedToId] ?? l.assignedToId)
                    ) : (
                      <span className="text-amber-700">{t.leads.unassigned}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-end tabular-nums text-ink-soft">
                    <bdi dir="ltr">
                      {l.firstResponseMs === undefined ? '—' : formatDuration(l.firstResponseMs)}
                    </bdi>
                  </td>
                  <td
                    className="px-4 py-3 text-end text-ink-muted"
                    title={l.createdAt}
                    suppressHydrationWarning
                  >
                    {formatRelative(l.createdAt, locale)}
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-ink-muted">
                  {leads.length === 0 && !params.toString() ? t.leads.empty : t.leads.noMatch}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
