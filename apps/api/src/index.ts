import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDbPool } from './db/client.js';
import { runMigrations } from './db/migrate.js';

async function main() {
  const config = loadConfig();
  const db = createDbPool(config.databaseUrl, config.repoRoot);

  await runMigrations(db);
  const { app } = await buildApp({ config, db });

  const shutdown = async () => {
    await app.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `Coursekit API listening on http://${config.host}:${config.port} (env=${config.nodeEnv}, db=${db.dialect})`,
  );
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
