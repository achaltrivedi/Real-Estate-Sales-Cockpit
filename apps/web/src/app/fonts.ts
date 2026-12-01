import { Cormorant_Garamond, IBM_Plex_Sans_Arabic, Jost } from 'next/font/google';

/** Self-hosted at build time by next/font (no runtime request to Google). */
export const display = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['300', '400', '500'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});
export const sans = Jost({ subsets: ['latin'], weight: ['300', '400', '500'], variable: '--font-sans', display: 'swap' });
/**
 * Not preloaded: the layout is shared by both locales, so a preload would make every English visit fetch
 * ~100 KB of Arabic font ahead of the hero renders. Arabic pages request it as soon as the CSS applies it.
 */
export const arabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic'],
  weight: ['300', '400', '500'],
  variable: '--font-arabic',
  display: 'swap',
  preload: false,
});
