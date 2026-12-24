import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const e2eDbDir = path.resolve(process.cwd(), 'data/local/e2e.pgdata');
fs.rmSync(e2eDbDir, { recursive: true, force: true });

const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: 'pglite://./data/local/e2e.pgdata',
  ENABLE_DEV_AUTH: 'true',
};

execSync('npm run setup:local', { stdio: 'inherit', env });
