import type { Locale } from '@gsc/contracts';
import { cookies } from 'next/headers';
import { DICTS, type Dict } from './i18n';

export const LOCALE_COOKIE = 'gsc_locale';
/** Which salesperson is using the dashboard ("my leads"). Empty = founder view (everyone). */
export const AGENT_COOKIE = 'gsc_agent';

export async function getPrefs(): Promise<{
  locale: Locale;
  t: Dict;
  agentId: string | undefined;
}> {
  const jar = await cookies();
  const locale: Locale = jar.get(LOCALE_COOKIE)?.value === 'ar' ? 'ar' : 'en';
  const agentId = jar.get(AGENT_COOKIE)?.value || undefined;
  return { locale, t: DICTS[locale], agentId };
}
