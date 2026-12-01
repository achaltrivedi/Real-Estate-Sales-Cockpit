import { ConfigError, loadConfig, type Config } from './config';
import { buildDeps, buildServer } from './server';

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const deps = buildDeps(process.env, config);
const app = await buildServer(deps, config);

// Fail fast with a fix-it hint instead of 500s on the first request. A hosted database can take a
// few seconds to accept the first connection (cold network path, pooler waking up), so retry briefly.
async function pingWithRetry(attempts = 5): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return await deps.store.ping();
    } catch (err) {
      if (i >= attempts) throw err;
      app.log.warn(
        { attempt: i, err: (err as Error).message },
        'store not reachable yet, retrying',
      );
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}
try {
  await pingWithRetry();
  if ((await deps.store.listSalespeople()).length === 0) {
    app.log.warn('Store has no seed data. Run: pnpm --filter @gsc/db seed');
  }
} catch (err) {
  app.log.fatal(
    { err },
    `Store "${deps.store.name}" unreachable. For DATA_DRIVER=postgres: pnpm db:up && pnpm --filter @gsc/db migrate && pnpm --filter @gsc/db seed`,
  );
  await app.close();
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error({ err }, 'shutdown failed');
        process.exit(1);
      },
    );
  });
}

await app.listen({ port: config.port, host: config.host });
deps.scheduler.start(); // follow-ups + send retries; stopped by app.close()
app.log.info(
  {
    store: deps.store.name,
    channel: deps.channel.name,
    crm: deps.crm.name,
    cors: config.corsOrigins,
  },
  'api ready',
);
