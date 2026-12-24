import { loadConfig } from '../config.js';
import { createDbPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';

async function main() {
  const config = loadConfig();
  const db = createDbPool(config.databaseUrl, config.repoRoot);
  try {
    const applied = await runMigrations(db);
    if (applied.length === 0) {
      console.log('Database is already up to date.');
    } else {
      console.log('Applied migrations:', applied.join(', '));
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
