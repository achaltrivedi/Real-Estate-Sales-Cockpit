import { ApiClientError } from '@gsc/contracts/client';
import { Card, Pill, formatDuration, tokens } from '@gsc/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  addNote,
  bookVisit,
  sendReply,
  setConversationStatus,
  setVisitStatus,
} from '@/app/actions';
import { ApiDown } from '@/components/ApiDown';
import { ActionButton, AssignSelect, StageSelect, selectClass } from '@/components/controls';
import { InlineForm, inputClass } from '@/components/InlineForm';
import { Thread } from '@/features/conversation/Thread';
import { api } from '@/lib/api';
import { formatBudget, formatDateTime, waLink } from '@/lib/format';
import { getPrefs } from '@/lib/prefs';

export const dynamic = 'force-dynamic';

const STATUS_COLOR = { bot: '#0E7C86', human: '#7C3AED', closed: '#64748B' } as const;
const VISIT_COLOR = {
  booked: '#7C3AED',
  done: '#16A34A',
  no_show: '#DC2626',
  cancelled: '#64748B',
} as const;

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { t, locale, agentId } = await getPrefs();

  let detail, salespeople, units;
  try {
    detail = await api('getLead', { params: { id } });
    [{ salespeople }, { units }] = await Promise.all([
      api('listSalespeople'),
      api('listUnits', { params: { id: detail.lead.projectId } }),
    ]);
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) notFound();
    return <ApiDown error={err} t={t} />;
  }
  const { lead, conversation, viewings, notes } = detail;
  const agentNames = Object.fromEntries(salespeople.map((s) => [s.id, s.name]));
  const unitCode = (unitId?: string) => units.find((u) => u.id === unitId)?.code;
  const q = lead.qualification;
  const viaWhatsApp = !!lead.phone && conversation.messages.some((m) => m.channel === 'whatsapp');
  const status = conversation.status;
  const field = (label: string, value: string | undefined) => (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-end font-medium text-ink">{value ?? t.lead.unknown}</dd>
    </div>
  );

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <Link href="/" className="text-sm text-ink-soft hover:text-brand">
        {t.lead.back}
      </Link>

      <header className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="me-auto">
          <h1 className="font-display text-3xl">
            <bdi>{lead.name ?? lead.phone ?? lead.id}</bdi>
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t.source[lead.source]} · {lead.locale.toUpperCase()} ·{' '}
            {formatDateTime(lead.createdAt, locale)}
            {lead.firstResponseMs !== undefined && (
              <>
                {` · ${t.leads.firstResponse}: `}
                <bdi dir="ltr">{formatDuration(lead.firstResponseMs)}</bdi>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            {t.lead.stage}
            <span className="flex items-center gap-2">
              <Pill color={tokens.colors.stage[lead.stage]}>{t.stage[lead.stage]}</Pill>
              <StageSelect
                leadId={lead.id}
                stage={lead.stage}
                labels={t.stage}
                ariaLabel={t.leads.changeStage}
              />
            </span>
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            {t.lead.owner}
            <AssignSelect
              leadId={lead.id}
              value={lead.assignedToId}
              team={salespeople}
              unassigned={t.leads.unassigned}
              away={t.leads.away}
              ariaLabel={t.lead.owner}
            />
          </label>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Conversation + human takeover */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="me-auto text-lg font-semibold">{t.lead.conversation}</h2>
            <Pill color={STATUS_COLOR[status]}>{t.convStatus[status]}</Pill>
            {status === 'bot' && (
              <ActionButton
                variant="primary"
                action={setConversationStatus.bind(null, conversation.id, 'human')}
              >
                {t.lead.takeOver}
              </ActionButton>
            )}
            {status === 'human' && (
              <ActionButton action={setConversationStatus.bind(null, conversation.id, 'bot')}>
                {t.lead.handBack}
              </ActionButton>
            )}
            {status !== 'closed' ? (
              <ActionButton
                variant="danger"
                action={setConversationStatus.bind(null, conversation.id, 'closed')}
              >
                {t.lead.close}
              </ActionButton>
            ) : (
              <ActionButton action={setConversationStatus.bind(null, conversation.id, 'human')}>
                {t.lead.reopen}
              </ActionButton>
            )}
          </div>
          <p className="rounded-lg bg-sand/60 px-3 py-2 text-xs text-ink-soft">
            {status === 'bot'
              ? t.lead.botMode
              : status === 'human'
                ? t.lead.humanMode
                : t.lead.closedMode}
          </p>

          <Thread messages={conversation.messages} t={t} locale={locale} agentNames={agentNames} />

          <div className="border-t border-ink/5 pt-4">
            <InlineForm
              action={sendReply.bind(null, conversation.id)}
              submit={t.lead.send}
              pending={t.lead.sending}
            >
              <textarea
                name="text"
                required
                maxLength={2000}
                rows={3}
                dir="auto"
                placeholder={t.lead.replyPlaceholder}
                className={inputClass}
              />
              <p className="text-xs text-ink-muted">
                {viaWhatsApp ? t.lead.replyWhatsApp : t.lead.replyWeb}
                {!agentId && ` ${t.lead.pickAgentHint}`}
              </p>
            </InlineForm>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-2 text-sm font-semibold">{t.lead.contact}</h2>
            {lead.phone ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <bdi dir="ltr" className="me-auto font-medium">
                  {lead.phone}
                </bdi>
                <a
                  href={`tel:${lead.phone}`}
                  className="rounded-lg border border-ink/15 px-3 py-1.5 hover:bg-ink/5"
                >
                  {t.lead.call}
                </a>
                <a
                  href={waLink(lead.phone)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-ink/15 px-3 py-1.5 hover:bg-ink/5"
                >
                  {t.lead.whatsapp}
                </a>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">{lead.email ?? t.lead.unknown}</p>
            )}
            {lead.optedOut && (
              <p className="mt-2 text-xs font-medium text-red-700">{t.lead.optedOut}</p>
            )}
          </Card>

          <Card>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t.lead.qualification}</h2>
              <span className="text-xs text-ink-muted">
                {t.lead.score}{' '}
                <span className="font-semibold tabular-nums text-ink">{q.score}</span>/100
              </span>
            </div>
            <dl className="divide-y divide-ink/5">
              {field(t.lead.budget, formatBudget(q.budgetMinAed, q.budgetMaxAed, locale))}
              {field(t.lead.unitType, q.unitType && t.unitType[q.unitType])}
              {field(t.lead.timeline, q.timeline && t.timeline[q.timeline])}
              {field(t.lead.purpose, q.purpose && t.purpose[q.purpose])}
              {field(t.lead.qualified, q.isQualified ? '✓' : t.lead.notYet)}
            </dl>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold">{t.lead.visits}</h2>
            {viewings.length === 0 && <p className="text-sm text-ink-muted">{t.lead.noVisits}</p>}
            <ul className="space-y-3">
              {viewings.map((v) => (
                <li key={v.id} className="rounded-lg border border-ink/10 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="me-auto font-medium">
                      {formatDateTime(v.startsAt, locale)}
                    </span>
                    <Pill color={VISIT_COLOR[v.status]}>{t.visitStatus[v.status]}</Pill>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    {t.visitMode[v.mode]}
                    {unitCode(v.unitId) && ` · ${unitCode(v.unitId)}`}
                    {v.salespersonId && ` · ${agentNames[v.salespersonId] ?? v.salespersonId}`}
                  </p>
                  {v.status === 'booked' && (
                    <div className="mt-2 flex flex-wrap gap-2">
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
                </li>
              ))}
            </ul>
            {lead.stage !== 'lost' && lead.stage !== 'reserved' && (
              <details className="rounded-lg bg-sand/40 p-3">
                <summary className="cursor-pointer text-sm font-medium text-brand">
                  {t.lead.bookVisit}
                </summary>
                <InlineForm
                  action={bookVisit.bind(null, lead.id, lead.interestedUnitIds[0])}
                  submit={t.lead.book}
                  className="mt-3 space-y-2"
                >
                  <label className="block text-xs text-ink-muted">
                    {t.lead.when}
                    <input
                      type="datetime-local"
                      name="startsAt"
                      required
                      className={`${inputClass} mt-1`}
                    />
                  </label>
                  <label className="block text-xs text-ink-muted">
                    {t.lead.mode}
                    <select name="mode" className={`${selectClass} mt-1 w-full`}>
                      <option value="in_person">{t.visitMode.in_person}</option>
                      <option value="video_call">{t.visitMode.video_call}</option>
                    </select>
                  </label>
                </InlineForm>
              </details>
            )}
          </Card>

          <Card className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold">{t.lead.notes}</h2>
              <p className="text-xs text-ink-muted">{t.lead.notesHint}</p>
            </div>
            <InlineForm action={addNote.bind(null, lead.id)} submit={t.lead.addNote}>
              <textarea
                name="text"
                required
                maxLength={2000}
                rows={2}
                dir="auto"
                placeholder={t.lead.notePlaceholder}
                className={inputClass}
              />
            </InlineForm>
            {notes.length === 0 && <p className="text-sm text-ink-muted">{t.lead.noNotes}</p>}
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n.id} className="rounded-lg bg-sand/40 px-3 py-2 text-sm">
                  <p dir="auto" className="whitespace-pre-wrap">
                    {n.text}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    {n.authorId ? `${agentNames[n.authorId] ?? n.authorId} · ` : ''}
                    {formatDateTime(n.createdAt, locale)}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </main>
  );
}
