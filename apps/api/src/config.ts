import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// From apps/api/src (or dist) -> repo root is 3 levels up
const repoRoot = path.resolve(__dirname, '../../..');

dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config(); // fallback to cwd .env if present

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  host: string;
  appOrigin: string;
  apiPublicUrl: string;
  databaseUrl: string;
  sessionSecret: string;
  cookieSecure: boolean;
  googleClientId: string;
  googleClientSecret: string;
  googleCallbackUrl: string;
  enableDevAuth: boolean;
  adminImportKey: string;
  rateLimitMax: number;
  repoRoot: string;
}

export function loadConfig(overrides: Partial<Record<string, string | undefined>> = {}): AppConfig {
  const env = { ...process.env, ...overrides };
  const rawEnv = env.NODE_ENV ?? 'development';
  const nodeEnv: AppConfig['nodeEnv'] =
    rawEnv === 'production' ? 'production' : rawEnv === 'test' ? 'test' : 'development';

  const enableDevAuth = env.ENABLE_DEV_AUTH === 'true';

  if (nodeEnv === 'production' && enableDevAuth) {
    throw new Error(
      'SECURITY ERROR: ENABLE_DEV_AUTH=true is strictly forbidden when NODE_ENV=production.',
    );
  }

  const sessionSecret =
    env.SESSION_SECRET ?? 'dev-only-change-me-to-32-plus-random-chars-in-prod';
  if (nodeEnv === 'production' && sessionSecret.length < 32) {
    throw new Error(
      'SECURITY ERROR: SESSION_SECRET must be at least 32 characters in production.',
    );
  }

  const port = Number.parseInt(env.PORT ?? '4000', 10);
  const rateLimitMax = Number.parseInt(env.RATE_LIMIT_MAX ?? '300', 10);

  return {
    nodeEnv,
    port: Number.isFinite(port) ? port : 4000,
    host: env.HOST ?? '0.0.0.0',
    appOrigin: env.APP_ORIGIN ?? 'http://localhost:5173',
    apiPublicUrl: env.API_PUBLIC_URL ?? 'http://localhost:4000',
    databaseUrl: env.DATABASE_URL ?? 'pglite://./data/local/coursekit.pgdata',
    sessionSecret,
    cookieSecure: env.COOKIE_SECURE === 'true' || nodeEnv === 'production',
    googleClientId: env.GOOGLE_CLIENT_ID ?? '',
    googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
    googleCallbackUrl:
      env.GOOGLE_CALLBACK_URL ?? 'http://localhost:4000/api/auth/google/callback',
    enableDevAuth: nodeEnv !== 'production' && enableDevAuth,
    adminImportKey: env.ADMIN_IMPORT_KEY ?? '',
    rateLimitMax: Number.isFinite(rateLimitMax) ? rateLimitMax : 300,
    repoRoot,
  };
}
