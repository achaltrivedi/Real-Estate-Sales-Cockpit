import { SampleDataBanner } from '@gsc/ui';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { dirOf } from '@/lib/i18n';
import { getPrefs } from '@/lib/prefs';
import './globals.css';

// Internal tool: keep it out of search results.
export const metadata: Metadata = { title: 'Sales Cockpit — Dashboard (sample data)', robots: { index: false, follow: false } };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, t } = await getPrefs();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body className="min-h-screen">
        <SampleDataBanner text={t.sampleBanner} />
        {children}
      </body>
    </html>
  );
}
