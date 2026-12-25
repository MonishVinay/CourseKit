import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { z, ZodError } from 'zod';
import type { AppConfig } from './config.js';
import type { DbPool } from './db/client.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCatalogueRoutes } from './routes/catalogue.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerSocialRoutes } from './routes/social.js';
import { registerTimetableRoutes } from './routes/timetables.js';
import { AppError } from './services/auth.js';
import { CatalogueCache } from './services/catalogueCache.js';

export interface BuildAppResult {
  app: FastifyInstance;
  catalogueCache: CatalogueCache;
}

export async function buildApp(options: {
  config: AppConfig;
  db: DbPool;
  enableRateLimit?: boolean;
}): Promise<BuildAppResult> {
  const { config, db, enableRateLimit = true } = options;
  const app = Fastify({
    logger: config.nodeEnv === 'test' ? false : { level: 'info' },
    trustProxy: true,
  });

  const catalogueCache = new CatalogueCache();

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024 } });
  await app.register(cors, {
    origin: config.appOrigin,
    credentials: true,
  });

  if (enableRateLimit) {
    await app.register(rateLimit, {
      global: true,
      max: config.rateLimitMax,
      timeWindow: '1 minute',
    });
  }

  // Basic security headers
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    return payload;
  });

  // CSRF Origin verification on mutating API calls in browser sessions
  app.addHook('onRequest', async (request) => {
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    if (!request.url.startsWith('/api/')) return;
    // Allow admin import with explicit API key
    if (request.url.startsWith('/api/admin/') && request.headers['x-admin-import-key']) return;

    const origin = request.headers.origin;
    if (origin) {
      const allowedOrigins = new Set([config.appOrigin, config.apiPublicUrl]);
      if (!allowedOrigins.has(origin)) {
        throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin request rejected.');
      }
    }
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: err.code,
        message: err.message,
        details: err.details,
      });
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Invalid request input.',
        details: z.flattenError(err),
      });
    }
    const maybeStatus = (err as { statusCode?: number }).statusCode;
    if (maybeStatus === 429) {
      return reply.status(429).send({
        error: 'RATE_LIMITED',
        message: 'Too many requests. Please slow down and try again shortly.',
      });
    }
    app.log.error(err);
    return reply.status(500).send({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
    });
  });

  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { status: 'ok', env: config.nodeEnv };
  });

  await registerAuthRoutes(app, db, config);
  await registerProfileRoutes(app, db, config);
  await registerCatalogueRoutes(app, db, config, catalogueCache);
  await registerTimetableRoutes(app, db, config, catalogueCache);
  await registerSocialRoutes(app, db, config, catalogueCache);

  // Serve built frontend SPA when available (production / single-service deployment)
  const webDistDir = path.join(config.repoRoot, 'apps/web/dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'NOT_FOUND', message: 'API route not found.' });
      }
      if (request.url.startsWith('/assets/')) {
        return reply.status(404).send({ error: 'NOT_FOUND', message: 'Static asset not found.' });
      }
      return reply.sendFile('index.html');
    });
  }

  return { app, catalogueCache };
}
