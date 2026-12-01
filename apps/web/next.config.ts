import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * Renders, photos, the 3D model and textures under public/. Next serves them with `max-age=0`, so every visit
 * re-checks each file (the rise sequence alone is 38 frames). Their names are not content-hashed (re-renders
 * replace them in place), so the browser keeps them for a day and then refreshes them in the background.
 */
const MEDIA_CACHE = 'public, max-age=86400, stale-while-revalidate=604800';

const config: NextConfig = {
  transpilePackages: ['@gsc/contracts', '@gsc/ui', '@gsc/3d'],
  async headers() {
    return [
      {
        source: '/:dir(tours|rise|cinematic|images|amenities|interiors|models|textures|brand)/:path*',
        headers: [{ key: 'Cache-Control', value: MEDIA_CACHE }],
      },
    ];
  },
};
export default withNextIntl(config);
