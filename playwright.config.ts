import { defineConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

function detectLocalChromium(): string | undefined {
  if (process.env.CI) return undefined;
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return undefined;
  const candidate = path.join(
    localAppData,
    'ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe',
  );
  return fs.existsSync(candidate) ? candidate : undefined;
}

const executablePath = detectLocalChromium();

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4100',
    headless: true,
    viewport: { width: 1280, height: 800 },
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: 'node apps/api/dist/index.js',
    url: 'http://127.0.0.1:4100/api/health',
    reuseExistingServer: false,
    env: {
      NODE_ENV: 'development',
      PORT: '4100',
      HOST: '127.0.0.1',
      APP_ORIGIN: 'http://127.0.0.1:4100',
      API_PUBLIC_URL: 'http://127.0.0.1:4100',
      DATABASE_URL: 'pglite://./data/local/e2e.pgdata',
      ENABLE_DEV_AUTH: 'true',
      COOKIE_SECURE: 'false',
      SESSION_SECRET: 'e2e-test-session-secret-over-32-chars-000',
    },
  },
});
