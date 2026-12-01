import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { DbHandle } from './client';
import * as schema from './schema';
import { loadSeed } from './seed-loader';
import { seedDatabase } from './seed-runner';
import { createTestDb } from './testing';

describe('@gsc/db', () => {
  let h: DbHandle;
  beforeEach(async () => {
    h = await createTestDb();
  });
  afterEach(async () => {
    await h.close();
  });

  it('loads and validates the seed file', () => {
    const seed = loadSeed();
    expect(seed.project.sample).toBe(true);
    expect(seed.units.length).toBeGreaterThan(0);
  });

  it('applies every migration to a fresh Postgres', async () => {
    const r = await h.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    );
    const rows = (
      Array.isArray(r) ? r : (r as unknown as { rows: { table_name: string }[] }).rows
    ).map((x) => x.table_name);
    for (const t of [
      'conversations',
      'leads',
      'messages',
      'payment_plans',
      'projects',
      'salespeople',
      'units',
      'viewings',
    ]) {
      expect(rows).toContain(t);
    }
  });

  it('turns on row-level security for every table (closes the Supabase Data API)', async () => {
    const r = await h.db.execute<{ relname: string }>(
      sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    const open = (
      Array.isArray(r) ? r : (r as unknown as { rows: { relname: string }[] }).rows
    ).map((x) => x.relname);
    expect(open).toEqual([]);
  });

  it('seeds idempotently and re-seeding applies edits to project.json', async () => {
    const seed = loadSeed();
    await seedDatabase(h.db, seed);
    await seedDatabase(h.db, seed); // second run must not throw or duplicate

    const units = await h.db.select().from(schema.units);
    expect(units).toHaveLength(seed.units.length);
    expect(await h.db.select().from(schema.salespeople)).toHaveLength(seed.salespeople.length);

    const first = seed.units[0]!;
    const edited = {
      ...seed,
      units: [
        { ...first, priceAed: first.priceAed + 1000, availability: 'sold' as const },
        ...seed.units.slice(1),
      ],
    };
    await seedDatabase(h.db, edited);
    const [row] = await h.db.select().from(schema.units).where(eq(schema.units.id, first.id));
    expect(row).toMatchObject({ priceAed: first.priceAed + 1000, availability: 'sold' });
  });
});

describe('usesTransactionPooler', () => {
  it('detects the Supabase transaction pooler port only', async () => {
    const { usesTransactionPooler } = await import('./client');
    expect(
      usesTransactionPooler('postgresql://u:p@aws-0-eu.pooler.supabase.com:6543/postgres'),
    ).toBe(true);
    expect(
      usesTransactionPooler('postgresql://u:p@aws-0-eu.pooler.supabase.com:5432/postgres'),
    ).toBe(false);
    expect(usesTransactionPooler('not a url')).toBe(false);
  });
});

describe('describeDatabaseUrl', () => {
  it('never includes the credentials', async () => {
    const { describeDatabaseUrl } = await import('./client');
    const out = describeDatabaseUrl(
      'postgresql://postgres.abc:s3cretPw@aws-0-x.pooler.supabase.com:5432/postgres?sslmode=require',
    );
    expect(out).toBe('aws-0-x.pooler.supabase.com:5432/postgres');
    expect(out).not.toContain('s3cretPw');
    expect(describeDatabaseUrl('nope')).toBe('(invalid DATABASE_URL)');
  });
});
