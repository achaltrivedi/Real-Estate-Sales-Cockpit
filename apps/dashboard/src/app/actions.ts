'use server';

import type { ConversationStatus, LeadStage, ViewingStatus } from '@gsc/contracts';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { api, apiErrorMessage } from '@/lib/api';
import { dubaiLocalToIso } from '@/lib/format';
import { AGENT_COOKIE, LOCALE_COOKIE, getPrefs } from '@/lib/prefs';
import {
  SESSION_COOKIE,
  SESSION_TTL_S,
  accessMode,
  createSession,
  passwordMatches,
  safeNextPath,
  verifySession,
} from '@/lib/session';

/** Result shown inline next to a form (useActionState). */
export interface FormState {
  error?: string;
  info?: string;
  /** Bumped on success so the form can reset itself. */
  ok?: number;
}

const YEAR = 365 * 24 * 3600;
const refresh = () => revalidatePath('/', 'layout');
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' ? v : '';
};

/**
 * Server actions can be POSTed to any route, including /login which the middleware skips, so every
 * action that touches lead data checks the session itself.
 */
async function requireSession() {
  const secret = process.env.DASHBOARD_PASSWORD;
  if (accessMode(secret) === 'locked')
    throw new Error('Dashboard locked: DASHBOARD_PASSWORD is not set');
  if (!secret) return;
  if (!(await verifySession(secret, (await cookies()).get(SESSION_COOKIE)?.value)))
    redirect('/login');
}

async function run(fn: () => Promise<unknown>): Promise<FormState> {
  await requireSession();
  try {
    await fn();
    refresh();
    return { ok: Date.now() };
  } catch (err) {
    return { error: apiErrorMessage(err) };
  }
}

// ---------- preferences / session ----------

export async function setLocale(locale: 'en' | 'ar') {
  (await cookies()).set(LOCALE_COOKIE, locale, { maxAge: YEAR, sameSite: 'lax', path: '/' });
  refresh();
}

export async function setAgent(agentId: string) {
  const jar = await cookies();
  if (agentId) jar.set(AGENT_COOKIE, agentId, { maxAge: YEAR, sameSite: 'lax', path: '/' });
  else jar.delete(AGENT_COOKIE);
  refresh();
}

export async function signIn(_prev: FormState, fd: FormData): Promise<FormState> {
  const secret = process.env.DASHBOARD_PASSWORD;
  const next = safeNextPath(str(fd, 'next'));
  if (!secret) redirect(next);
  if (!(await passwordMatches(secret, str(fd, 'password')))) {
    const { t } = await getPrefs();
    return { error: t.login.wrong };
  }
  (await cookies()).set(SESSION_COOKIE, await createSession(secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_TTL_S,
    path: '/',
  });
  redirect(next);
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}

// ---------- leads ----------

export async function changeStage(leadId: string, stage: LeadStage): Promise<FormState> {
  return run(() => api('patchLead', { params: { id: leadId }, body: { stage } }));
}

export async function assignLead(leadId: string, assignedToId: string): Promise<FormState> {
  return run(() => api('patchLead', { params: { id: leadId }, body: { assignedToId } }));
}

export async function addNote(leadId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { agentId } = await getPrefs();
  return run(() =>
    api('addLeadNote', {
      params: { id: leadId },
      body: { text: str(fd, 'text'), authorId: agentId },
    }),
  );
}

// ---------- conversation / human takeover ----------

export async function sendReply(
  conversationId: string,
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  await requireSession();
  const { agentId, t } = await getPrefs();
  try {
    const r = await api('sendAgentMessage', {
      params: { id: conversationId },
      body: { text: str(fd, 'text'), authorId: agentId },
    });
    refresh();
    return {
      ok: Date.now(),
      info: r.delivery === 'retry_queued' ? t.lead.retryQueued : undefined,
    };
  } catch (err) {
    return { error: apiErrorMessage(err) };
  }
}

export async function setConversationStatus(
  conversationId: string,
  status: ConversationStatus,
): Promise<FormState> {
  return run(() => api('patchConversation', { params: { id: conversationId }, body: { status } }));
}

// ---------- site visits ----------

export async function bookVisit(
  leadId: string,
  unitId: string | undefined,
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  const startsAt = dubaiLocalToIso(str(fd, 'startsAt'));
  if (!startsAt) return { error: 'Pick a date and time' };
  const mode = str(fd, 'mode') === 'video_call' ? 'video_call' : 'in_person';
  return run(() => api('createViewing', { body: { leadId, unitId, startsAt, mode } }));
}

export async function setVisitStatus(viewingId: string, status: ViewingStatus): Promise<FormState> {
  return run(() => api('patchViewing', { params: { id: viewingId }, body: { status } }));
}
