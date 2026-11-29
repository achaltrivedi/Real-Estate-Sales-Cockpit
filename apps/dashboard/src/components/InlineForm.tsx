'use client';

import { useActionState, useEffect, useRef, type ReactNode } from 'react';
import type { FormState } from '@/app/actions';

/** A form bound to a server action, with pending state, inline error/info and reset on success. */
export function InlineForm({
  action,
  children,
  submit,
  pending: pendingLabel,
  className,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: ReactNode;
  submit: string;
  pending?: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state.ok]);

  return (
    <form ref={ref} action={formAction} className={className ?? 'space-y-2'}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button
          disabled={pending}
          className="rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50"
        >
          {pending && pendingLabel ? pendingLabel : submit}
        </button>
        {state.error && (
          <span role="alert" className="text-xs text-red-700">
            {state.error}
          </span>
        )}
        {state.info && <span className="text-xs text-amber-700">{state.info}</span>}
      </div>
    </form>
  );
}

export const inputClass =
  'w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';
