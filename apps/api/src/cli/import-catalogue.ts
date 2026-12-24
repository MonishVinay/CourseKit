import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { createDbPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { importCatalogueFromFile } from '../importers/catalogue.js';

async function main() {
  const config = loadConfig();
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const rawFile = args[0] ?? path.join(config.repoRoot, 'data/seed/2026-27-semester-2.json');
  const filePath = path.isAbsolute(rawFile)
    ? rawFile
    : fs.existsSync(path.resolve(process.cwd(), rawFile))
      ? path.resolve(process.cwd(), rawFile)
      : path.resolve(config.repoRoot, rawFile);

  const db = createDbPool(config.databaseUrl, config.repoRoot);
  try {
    await runMigrations(db);
    const res = await importCatalogueFromFile(db, filePath, { setActive: true });
    console.log(
      `Catalogue imported: semester=${res.semesterCode} (id=${res.semesterId}), courses=${res.coursesImported}, sections=${res.sectionsImported}`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Catalogue import failed:', err);
  process.exit(1);
});
