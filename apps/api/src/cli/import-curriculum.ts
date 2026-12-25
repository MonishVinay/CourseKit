import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { createDbPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { importCurriculumFromFiles } from '../importers/curriculum.js';

async function main() {
  const config = loadConfig();
  const args = process.argv.slice(2);
  const branchesPath = args[0]
    ? path.resolve(process.cwd(), args[0])
    : path.join(config.repoRoot, 'data/seed/branches.json');
  const cdcsPath = args[1]
    ? path.resolve(process.cwd(), args[1])
    : path.join(config.repoRoot, 'data/seed/CDCs.json');
  const defaultNewCdcsPath = path.join(config.repoRoot, 'data/seed/NewCDCs.json');
  const newCdcsPath = args[2]
    ? path.resolve(process.cwd(), args[2])
    : fs.existsSync(defaultNewCdcsPath)
      ? defaultNewCdcsPath
      : undefined;

  const db = createDbPool(config.databaseUrl, config.repoRoot);
  try {
    await runMigrations(db);
    const res = await importCurriculumFromFiles(db, branchesPath, cdcsPath, newCdcsPath);
    console.log(
      `Curriculum imported: ${res.programmesCount} programmes, ${res.requirementsCount} requirement entries${newCdcsPath ? ' (with NewCDCs.json for 1-2)' : ''}.`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Curriculum import failed:', err);
  process.exit(1);
});
