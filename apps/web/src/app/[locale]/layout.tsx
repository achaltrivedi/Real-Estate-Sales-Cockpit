import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ChatProvider } from '@/features/chat-widget';
import { SiteFooter, SiteHeader } from '@/features/site';
import { routing } from '@/i18n/routing';
import { arabic, arabicLatin, display, sans } from '../fonts';
import '../globals.css';

const title = 'Azure Crest Residences — Sample Project';
const description = 'Waterfront residences above the shoreline. Genesis Studio sales cockpit demo (fictional project).';

/**
 * Link previews use app/opengraph-image.jpg. On Vercel its absolute URL comes from the production domain
 * automatically; NEXT_PUBLIC_SITE_URL overrides it (e.g. a custom domain).
 */
export const metadata: Metadata = {
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL) } : {}),
  title,
  description,
  openGraph: { title, description, siteName: 'Azure Crest Residences', type: 'website' },
  twitter: { card: 'summary_large_image', title, description },
};

/** Prerender every locale at build time, so pages are served as static HTML from the CDN (no server render per visit). */
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!(routing.locales as readonly string[]).includes(locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();

  return (
    <html lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'} className={`${display.variable} ${sans.variable} ${arabic.variable} ${arabicLatin.variable}`}>
      <body className="min-h-screen">
        <NextIntlClientProvider messages={messages}>
          <SiteHeader />
          <ChatProvider>{children}</ChatProvider>
          <SiteFooter />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
