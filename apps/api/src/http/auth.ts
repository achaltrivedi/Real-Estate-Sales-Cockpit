import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Set from the contract registry (`auth: 'staff'`) or on hand-written staff routes. */
    auth?: 'staff';
  }
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Sales-team endpoints need `Authorization: Bearer <STAFF_API_TOKEN>`. Without a token configured
 * (local dev; refused in production by config) they stay open. Register before the routes.
 */
export function registerStaffAuth(app: FastifyInstance, token: string | undefined) {
  if (!token) return;
  const expected = digest(token);
  app.addHook('onRequest', async (req, reply) => {
    if (req.routeOptions.config?.auth !== 'staff') return;
    const header = req.headers.authorization;
    const given = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
    // Hash first so the comparison is constant-time regardless of length.
    if (!given || !timingSafeEqual(digest(given), expected)) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
  });
}
