import type { Locale, Message } from '@gsc/contracts';
import { formatDateTime } from '@/lib/format';
import type { Dict } from '@/lib/i18n';

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

/**
 * The buyer's conversation as the sales team sees it: buyer on the reading-start side, bot and
 * agents on the other, system notices centred. Each bubble picks its own direction (dir="auto"),
 * so an Arabic message reads right-to-left inside the English UI and vice versa.
 */
export function Thread({
  messages,
  t,
  locale,
  agentNames,
}: {
  messages: Message[];
  t: Dict;
  locale: Locale;
  agentNames: Record<string, string>;
}) {
  if (!messages.length)
    return <p className="py-8 text-center text-sm text-ink-muted">{t.lead.noMessages}</p>;
  return (
    <ol className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pe-1">
      {messages.map((m) => {
        if (m.role === 'system')
          return (
            <li
              key={m.id}
              className="mx-auto max-w-md text-center text-xs text-ink-muted"
              dir="auto"
            >
              {m.text}
            </li>
          );
        const ours = m.role !== 'buyer';
        const who =
          m.role === 'agent' && m.authorId
            ? (agentNames[m.authorId] ?? t.role.agent)
            : t.role[m.role];
        return (
          <li
            key={m.id}
            className={cx(
              'flex max-w-[85%] flex-col',
              ours ? 'self-end items-end' : 'self-start items-start',
            )}
          >
            <span className="mb-0.5 text-[11px] text-ink-muted">
              {who} · {m.channel === 'whatsapp' ? 'WhatsApp' : 'Web'} ·{' '}
              {formatDateTime(m.createdAt, locale)}
            </span>
            <div
              dir="auto"
              className={cx(
                'whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm',
                m.role === 'buyer' && 'bg-sand text-ink',
                m.role === 'assistant' && 'bg-brand-light text-ink',
                m.role === 'agent' && 'bg-brand text-white',
              )}
            >
              {m.text}
            </div>
            {m.quickReplies && m.quickReplies.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {m.quickReplies.map((q) => (
                  <span
                    key={q.id}
                    dir="auto"
                    className="rounded-pill border border-ink/10 px-2 py-0.5 text-[11px] text-ink-muted"
                  >
                    {q.label}
                  </span>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
