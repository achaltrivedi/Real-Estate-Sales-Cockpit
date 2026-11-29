'use client';

import type { LeadStage, Salesperson } from '@gsc/contracts';
import { STAGE_TRANSITIONS } from '@gsc/contracts';
import { useState, useTransition, type ReactNode } from 'react';
import {
  assignLead,
  changeStage,
  setAgent,
  setLocale,
  signOut,
  type FormState,
} from '@/app/actions';

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

export const selectClass =
  'rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:opacity-50';

export function AgentPicker({
  team,
  value,
  label,
  everyone,
}: {
  team: Salesperson[];
  value: string | undefined;
  label: string;
  everyone: string;
}) {
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm text-ink-soft">
      <span className="hidden sm:inline">{label}</span>
      <select
        className={selectClass}
        value={value ?? ''}
        disabled={pending}
        onChange={(e) => start(() => setAgent(e.target.value))}
      >
        <option value="">{everyone}</option>
        {team.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function LangToggle({ to, label }: { to: 'en' | 'ar'; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      lang={to}
      disabled={pending}
      onClick={() => start(() => setLocale(to))}
      className="rounded-lg px-2.5 py-1.5 text-sm text-ink-soft hover:bg-ink/5"
    >
      {label}
    </button>
  );
}

export function SignOutButton({ label }: { label: string }) {
  return (
    <form action={signOut}>
      <button className="rounded-lg px-2.5 py-1.5 text-sm text-ink-soft hover:bg-ink/5">
        {label}
      </button>
    </form>
  );
}

/** Runs a server action on click; shows its error inline. */
export function ActionButton({
  action,
  children,
  variant = 'ghost',
  className,
}: {
  action: () => Promise<FormState>;
  children: ReactNode;
  variant?: 'primary' | 'ghost' | 'danger';
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError((await action()).error);
          })
        }
        className={cx(
          'rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50',
          variant === 'primary' && 'bg-brand text-white hover:bg-brand-dark',
          variant === 'ghost' && 'border border-ink/15 text-ink hover:bg-ink/5',
          variant === 'danger' && 'border border-red-200 text-red-700 hover:bg-red-50',
          className,
        )}
      >
        {children}
      </button>
      {error && (
        <span role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}

/** Only the moves the contract allows (STAGE_TRANSITIONS), so the API never has to say no. */
export function StageSelect({
  leadId,
  stage,
  labels,
  ariaLabel,
}: {
  leadId: string;
  stage: LeadStage;
  labels: Record<LeadStage, string>;
  ariaLabel: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex flex-col">
      <select
        aria-label={ariaLabel}
        className={selectClass}
        value={stage}
        disabled={pending}
        onChange={(e) => {
          const to = e.target.value as LeadStage;
          start(async () => setError((await changeStage(leadId, to)).error));
        }}
      >
        <option value={stage}>{labels[stage]}</option>
        {STAGE_TRANSITIONS[stage].map((s) => (
          <option key={s} value={s}>
            → {labels[s]}
          </option>
        ))}
      </select>
      {error && <span className="mt-1 text-xs text-red-700">{error}</span>}
    </span>
  );
}

export function AssignSelect({
  leadId,
  value,
  team,
  unassigned,
  away,
  ariaLabel,
}: {
  leadId: string;
  value: string | undefined;
  team: Salesperson[];
  unassigned: string;
  away: string;
  ariaLabel: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex flex-col">
      <select
        aria-label={ariaLabel}
        className={selectClass}
        value={value ?? ''}
        disabled={pending}
        onChange={(e) => {
          const id = e.target.value;
          if (id) start(async () => setError((await assignLead(leadId, id)).error));
        }}
      >
        {!value && <option value="">{unassigned}</option>}
        {team.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.available ? '' : ` (${away})`}
          </option>
        ))}
      </select>
      {error && <span className="mt-1 text-xs text-red-700">{error}</span>}
    </span>
  );
}
