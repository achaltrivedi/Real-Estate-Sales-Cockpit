// pnpm --filter @gsc/db migrate   (DATABASE_URL from the shell or the repo-root .env; local: `pnpm db:up` first)
import { createDb, DEFAULT_DATABASE_URL, describeDatabaseUrl } from '../src/client';
import { migrateDb } from '../src/migrate';

const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
console.log(`→ migrating ${describeDatabaseUrl(url)}`);
const handle = createDb(url, { max: 1 });
try {
  await migrateDb(handle);
  console.log('✓ migrations applied');
} finally {
  await handle.close();
}
