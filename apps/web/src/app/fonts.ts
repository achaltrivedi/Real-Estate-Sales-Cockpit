import localFont from 'next/font/local';

/**
 * Self-hosted from ./_fonts (see its README for sources and licences). next/font/google fetched these from Google at
 * build time and failed intermittently, so local files keep every build offline and deterministic.
 * unicode-range values are Google Fonts' own latin / arabic subset ranges (next/font only accepts literals here).
 */

/** Variable fonts: one file serves weights 300-500. */
export const display = localFont({
  src: [
    { path: './_fonts/cormorant-garamond-latin.woff2', weight: '300 500', style: 'normal' },
    { path: './_fonts/cormorant-garamond-italic-latin.woff2', weight: '300 500', style: 'italic' },
  ],
  variable: '--font-display',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

export const sans = localFont({
  src: [{ path: './_fonts/jost-latin.woff2', weight: '300 500', style: 'normal' }],
  variable: '--font-sans',
  display: 'swap',
  adjustFontFallback: 'Arial',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/**
 * Not preloaded: the layout is shared by both locales, so a preload would make every English visit fetch
 * ~100 KB of Arabic font ahead of the hero renders. Arabic pages request it as soon as the CSS applies it.
 */
export const arabic = localFont({
  src: [
    { path: './_fonts/ibm-plex-sans-arabic-300-arabic.woff2', weight: '300', style: 'normal' },
    { path: './_fonts/ibm-plex-sans-arabic-400-arabic.woff2', weight: '400', style: 'normal' },
    { path: './_fonts/ibm-plex-sans-arabic-500-arabic.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-arabic',
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Arial',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC',
    },
  ],
});

/**
 * Plex Arabic's own Latin glyphs (digits, prices, unit codes on Arabic pages). Listed before `arabic` in the RTL font
 * stack; no fallback face of its own, so characters outside the latin range fall through to the Arabic face, not to Arial.
 */
export const arabicLatin = localFont({
  src: [
    { path: './_fonts/ibm-plex-sans-arabic-300-latin.woff2', weight: '300', style: 'normal' },
    { path: './_fonts/ibm-plex-sans-arabic-400-latin.woff2', weight: '400', style: 'normal' },
    { path: './_fonts/ibm-plex-sans-arabic-500-latin.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-arabic-latin',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});
