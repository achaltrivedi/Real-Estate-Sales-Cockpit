import type { Salesperson } from '@gsc/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AgentPicker, LangToggle, SignOutButton } from '@/components/controls';
import { LiveRefresh } from '@/features/live/LiveRefresh';
import { api } from '@/lib/api';
import { getPrefs } from '@/lib/prefs';

export default async function CockpitLayout({ children }: { children: ReactNode }) {
  const { locale, t, agentId } = await getPrefs();
  // The header must render even when the API is down (the page then explains what to do).
  const team: Salesperson[] = await api('listSalespeople')
    .then((r) => r.salespeople)
    .catch(() => []);

  return (
    <>
      <header className="border-b border-ink/5 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="font-display text-xl text-ink">
            {t.appName}
          </Link>
          <nav className="flex gap-1 text-sm">
            <Link href="/" className="rounded-lg px-3 py-1.5 text-ink-soft hover:bg-ink/5">
              {t.nav.overview}
            </Link>
            <Link href="/visits" className="rounded-lg px-3 py-1.5 text-ink-soft hover:bg-ink/5">
              {t.nav.visits}
            </Link>
          </nav>
          <div className="ms-auto flex flex-wrap items-center gap-3">
            <LiveRefresh live={t.live} reconnecting={t.reconnecting} />
            <AgentPicker team={team} value={agentId} label={t.viewingAs} everyone={t.allAgents} />
            <LangToggle to={locale === 'ar' ? 'en' : 'ar'} label={t.switchLang} />
            {process.env.DASHBOARD_PASSWORD && <SignOutButton label={t.nav.signOut} />}
          </div>
        </div>
      </header>
      {children}
    </>
  );
}
