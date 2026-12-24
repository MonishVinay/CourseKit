import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig, type AppConfig } from '../config.js';
import { createDbPool, type DbPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { importCatalogueFromFile } from '../importers/catalogue.js';
import { importCurriculumFromFiles } from '../importers/curriculum.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const sessionEntry = arr.find((c) => c.startsWith('coursekit_session='));
  return sessionEntry ? sessionEntry.split(';')[0] : '';
}

describe('Scale & Concurrency Simulation: 200 Students & 50 Concurrent Users', () => {
  let db: DbPool;
  let config: AppConfig;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  const studentCookies: string[] = [];
  let sampleCourses: { offeringId: number; sections: { id: number }[] }[] = [];

  beforeAll(async () => {
    config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'pglite://:memory:',
      ENABLE_DEV_AUTH: 'true',
      SESSION_SECRET: 'concurrency-test-secret-over-32-chars-9999',
    });
    db = createDbPool(config.databaseUrl, config.repoRoot);
    await runMigrations(db);
    await importCurriculumFromFiles(
      db,
      path.join(config.repoRoot, 'data/seed/branches.json'),
      path.join(config.repoRoot, 'data/seed/CDCs.json'),
    );
    await importCatalogueFromFile(
      db,
      path.join(config.repoRoot, 'data/seed/2026-27-semester-2.json'),
    );

    const built = await buildApp({ config, db, enableRateLimit: false });
    app = built.app;

    const catRes = await app.inject({ method: 'GET', url: '/api/catalogue' });
    sampleCourses = catRes
      .json()
      .courses.filter((c: { sections: unknown[] }) => c.sections.length > 0)
      .slice(0, 12);

    // Provision 200 simulated students
    for (let i = 1; i <= 200; i++) {
      const padded = String(1000 + i);
      const email = `f2025${padded}@hyderabad.bits-pilani.ac.in`;
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/dev/login',
        payload: { email },
      });
      expect(res.statusCode).toBe(200);
      studentCookies.push(extractCookie(res.headers['set-cookie']));
    }
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('handles 50 concurrent users performing registration-rush operations cleanly', async () => {
    const activeCookies = studentCookies.slice(0, 50);

    const startedAt = Date.now();
    const results = await Promise.all(
      activeCookies.map(async (cookie, idx) => {
        // 1. Catalogue fetch (cached)
        const cat = await app.inject({ method: 'GET', url: '/api/catalogue' });
        expect(cat.statusCode).toBe(200);

        // 2. Get or create default timetable
        const list = await app.inject({ method: 'GET', url: '/api/timetables', headers: { cookie } });
        expect(list.statusCode).toBe(200);
        const ttId = list.json().timetables[0].id as string;

        // 3. Pick 4 courses and save selections
        const picks = sampleCourses.slice(idx % 4, (idx % 4) + 4).map((c) => ({
          offeringId: c.offeringId,
          sectionId: c.sections[0].id,
        }));
        const save = await app.inject({
          method: 'PUT',
          url: `/api/timetables/${ttId}/sections`,
          headers: { cookie },
          payload: { selections: picks },
        });
        expect(save.statusCode).toBe(200);

        // 4. Start registration copy + mark first section registered
        const reg = await app.inject({
          method: 'POST',
          url: '/api/timetables/start-registration',
          headers: { cookie },
          payload: { sourceDraftId: ttId },
        });
        expect(reg.statusCode).toBe(201);
        const regId = reg.json().timetable.id as string;

        const mark = await app.inject({
          method: 'PATCH',
          url: `/api/timetables/${regId}/registrations`,
          headers: { cookie },
          payload: { updates: [{ sectionId: picks[0].sectionId, isRegistered: true }] },
        });
        expect(mark.statusCode).toBe(200);

        // 5. Social username search
        const search = await app.inject({
          method: 'GET',
          url: '/api/social/search?q=5-10',
          headers: { cookie },
        });
        expect(search.statusCode).toBe(200);

        return reg.json().timetable.id;
      }),
    );

    const elapsedMs = Date.now() - startedAt;
    expect(results).toHaveLength(50);
    expect(elapsedMs).toBeLessThan(15_000);
  }, 30_000);

  it('protects against lost updates when 10 concurrent edits target the same timetable version', async () => {
    const cookie = studentCookies[55];
    const list = await app.inject({ method: 'GET', url: '/api/timetables', headers: { cookie } });
    const tt = list.json().timetables[0];

    const outcomes = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        app.inject({
          method: 'PUT',
          url: `/api/timetables/${tt.id}/sections`,
          headers: { cookie },
          payload: {
            selections: [
              {
                offeringId: sampleCourses[idx % 5].offeringId,
                sectionId: sampleCourses[idx % 5].sections[0].id,
              },
            ],
            expectedVersion: tt.version,
          },
        }),
      ),
    );

    const successes = outcomes.filter((r) => r.statusCode === 200);
    const conflicts = outcomes.filter((r) => r.statusCode === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(9);
  });
});
