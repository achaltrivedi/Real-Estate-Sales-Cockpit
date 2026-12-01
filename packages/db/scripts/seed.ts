// pnpm --filter @gsc/db seed   (after migrate). Idempotent: upserts the fictional project, never touches leads.
import { createDb, DEFAULT_DATABASE_URL, describeDatabaseUrl } from '../src/client';
import { seedDatabase } from '../src/seed-runner';
import { loadSeed } from '../src/seed-loader';

const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
console.log(`→ seeding ${describeDatabaseUrl(url)}`);
const handle = createDb(url, { max: 1 });
try {
  const r = await seedDatabase(handle.db, loadSeed());
  console.log(`✓ seeded ${r.units} units, ${r.salespeople} salespeople`);
} finally {
  await handle.close();
}
