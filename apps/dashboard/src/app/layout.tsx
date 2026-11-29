import { SampleDataBanner } from '@gsc/ui';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { dirOf } from '@/lib/i18n';
import { getPrefs } from '@/lib/prefs';
import './globals.css';

export const metadata: Metadata = { title: 'Sales Cockpit — Dashboard (sample data)' };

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
