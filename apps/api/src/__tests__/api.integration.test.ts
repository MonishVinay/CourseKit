import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig, type AppConfig } from '../config.js';
import { createDbPool, type DbPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { importCatalogueFromFile } from '../importers/catalogue.js';
import { importCurriculumFromFiles } from '../importers/curriculum.js';
import { findDuplicateComponentSelections } from '../services/timetables.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const sessionEntry = arr.find((c) => c.startsWith('coursekit_session='));
  return sessionEntry ? sessionEntry.split(';')[0] : '';
}

describe('Coursekit API Integration, Privacy, and Registration Tests', () => {
  let db: DbPool;
  let config: AppConfig;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let catalogueCourses: {
    offeringId: number;
    code: string;
    examStatus?: string;
    examInfoComplete: boolean;
    sections: { id: number; sectionCode: string; component: string }[];
  }[];

  beforeAll(async () => {
    config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'pglite://:memory:',
      ENABLE_DEV_AUTH: 'true',
      ADMIN_IMPORT_KEY: 'test-admin-key',
      SESSION_SECRET: 'test-secret-with-more-than-32-characters-1234',
    });
    db = createDbPool(config.databaseUrl, config.repoRoot);
    await runMigrations(db);
    await importCurriculumFromFiles(
      db,
      path.join(config.repoRoot, 'data/seed/branches.json'),
      path.join(config.repoRoot, 'data/seed/CDCs.json'),
      path.join(config.repoRoot, 'data/seed/NewCDCs.json'),
    );
    await importCatalogueFromFile(
      db,
      path.join(config.repoRoot, 'data/seed/2026-27-semester-2.json'),
    );

    const built = await buildApp({ config, db, enableRateLimit: false });
    app = built.app;

    const catRes = await app.inject({ method: 'GET', url: '/api/catalogue' });
    expect(catRes.statusCode).toBe(200);
    catalogueCourses = catRes.json().courses;
    expect(catalogueCourses.length).toBe(405);

    const byCode = new Map(catalogueCourses.map((c) => [c.code, c]));
    expect(byCode.get('CS F266')?.examStatus).toBe('no_exam');
    expect(byCode.get('CS F366')?.examStatus).toBe('no_exam');
    expect(byCode.get('EEE F245')?.examStatus).toBe('no_exam');
    expect(byCode.get('BITS U104')?.examStatus).toBe('incomplete');
    expect(byCode.get('HSS F101')?.examStatus).toBe('incomplete');
    expect(byCode.get('CS F211')?.examStatus).toBe('complete');
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('rejects ENABLE_DEV_AUTH=true and DEMO_MODE=true in production and hides dev auth routes', async () => {
    expect(() => loadConfig({ NODE_ENV: 'production', ENABLE_DEV_AUTH: 'true' })).toThrow();
    expect(() => loadConfig({ NODE_ENV: 'production', DEMO_MODE: 'true' })).toThrow();

    const prodConfig = loadConfig({
      NODE_ENV: 'production',
      ENABLE_DEV_AUTH: 'false',
      DEMO_MODE: 'false',
      SESSION_SECRET: 'prod-secret-at-least-32-characters-long-xyz',
    });
    const prodApp = (await buildApp({ config: prodConfig, db, enableRateLimit: false })).app;
    const res = await prodApp.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250047@hyderabad.bits-pilani.ac.in' },
    });
    expect(res.statusCode).toBe(404);
    const accRes = await prodApp.inject({
      method: 'GET',
      url: '/api/auth/dev/accounts',
    });
    expect(accRes.statusCode).toBe(404);

    // Missing hashed frontend assets must return 404 rather than HTML SPA fallback
    const missingAssetRes = await prodApp.inject({
      method: 'GET',
      url: '/assets/nonexistent-stale-hash.js',
    });
    expect(missingAssetRes.statusCode).toBe(404);

    await prodApp.close();
  });

  it('supports ETag 304 caching on /api/catalogue', async () => {
    const first = await app.inject({ method: 'GET', url: '/api/catalogue' });
    expect(first.statusCode).toBe(200);
    const etag = first.headers.etag as string;
    expect(etag).toBeTruthy();

    const second = await app.inject({
      method: 'GET',
      url: '/api/catalogue',
      headers: { 'if-none-match': etag },
    });
    expect(second.statusCode).toBe(304);
  });

  it('supports onboarding for single, dual, and awaiting_dual and CDC discovery with alternatives', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250047@hyderabad.bits-pilani.ac.in' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = extractCookie(login.headers['set-cookie']);

    // Awaiting dual
    const awaitingRes = await app.inject({
      method: 'PUT',
      url: '/api/profile/onboarding',
      headers: { cookie },
      payload: {
        degreeType: 'awaiting_dual',
        primaryBranchCode: 'B5',
        currentSemester: '1-1',
      },
    });
    expect(awaitingRes.statusCode).toBe(200);
    expect(awaitingRes.json().student.effectiveProgrammeCode).toBe('B5');

    // Dual degree
    const dualRes = await app.inject({
      method: 'PUT',
      url: '/api/profile/onboarding',
      headers: { cookie },
      payload: {
        degreeType: 'dual',
        primaryBranchCode: 'B3',
        secondaryBranchCode: 'A7',
        currentSemester: '2-1',
      },
    });
    expect(dualRes.statusCode).toBe(200);
    expect(dualRes.json().student.effectiveProgrammeCode).toBe('B3A7');

    // Single degree A7 sem 2-1 -> should contain ECON/MGTS F211/F211 as alternative requirement!
    const singleRes = await app.inject({
      method: 'PUT',
      url: '/api/profile/onboarding',
      headers: { cookie },
      payload: {
        degreeType: 'single',
        primaryBranchCode: 'A7',
        currentSemester: '2-1',
      },
    });
    expect(singleRes.statusCode).toBe(200);

    const recRes = await app.inject({
      method: 'GET',
      url: '/api/curriculum/my-recommendations',
      headers: { cookie },
    });
    expect(recRes.statusCode).toBe(200);
    const recJson = recRes.json();
    expect(recJson.hasVerifiedBatchCurriculum).toBe(false);
    const altReq = recJson.requirements.find((r: { requirementType: string }) => r.requirementType === 'alternative');
    expect(altReq).toBeTruthy();
    expect(altReq.options.map((o: { courseCode: string }) => o.courseCode)).toEqual([
      'ECON F211',
      'MGTS F211',
    ]);

    // Single degree A5 sem 1-2 -> uses NewCDCs.json with U-series alternatives offered in active Sem 2
    const a5Res = await app.inject({
      method: 'PUT',
      url: '/api/profile/onboarding',
      headers: { cookie },
      payload: {
        degreeType: 'single',
        primaryBranchCode: 'A5',
        currentSemester: '1-2',
      },
    });
    expect(a5Res.statusCode).toBe(200);

    const a5RecRes = await app.inject({
      method: 'GET',
      url: '/api/curriculum/my-recommendations',
      headers: { cookie },
    });
    expect(a5RecRes.statusCode).toBe(200);
    const a5Rec = a5RecRes.json();
    expect(a5Rec.hasVerifiedBatchCurriculum).toBe(false);
    const mathAlt = a5Rec.requirements.find(
      (r: { rawSpec: string }) => r.rawSpec === 'MATH/MATH U102/U112',
    );
    expect(mathAlt).toBeTruthy();
    expect(mathAlt.requirementType).toBe('alternative');
    expect(mathAlt.options.map((o: { courseCode: string }) => o.courseCode)).toEqual([
      'MATH U102',
      'MATH U112',
    ]);
    expect(mathAlt.options.every((o: { offeredInActiveSemester: boolean }) => o.offeredInActiveSemester)).toBe(true);
  });

  it('enforces 8-course limit, unlimited extras, independent L/T/P, drafts, and registration workflow', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250091@hyderabad.bits-pilani.ac.in' },
    });
    const cookie = extractCookie(login.headers['set-cookie']);

    const listRes = await app.inject({ method: 'GET', url: '/api/timetables', headers: { cookie } });
    expect(listRes.statusCode).toBe(200);
    const draft1 = listRes.json().timetables[0];
    expect(draft1.isMain).toBe(true);

    // Pick 9 distinct courses that have sections
    const nineCourses = catalogueCourses.filter((c) => c.sections.length > 0).slice(0, 9);
    const nineSelections = nineCourses.map((c) => ({
      offeringId: c.offeringId,
      sectionId: c.sections[0].id,
    }));

    const overLimit = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draft1.id}/sections`,
      headers: { cookie },
      payload: { selections: nineSelections, expectedVersion: draft1.version },
    });
    expect(overLimit.statusCode).toBe(400);
    expect(overLimit.json().error).toBe('MAX_COURSES_EXCEEDED');

    // 8 distinct courses (with multiple independent L/T/P sections on a multi-component course) should succeed
    const eightSelections = nineSelections.slice(0, 8);
    const multiCompCourse = nineCourses
      .slice(0, 8)
      .find((c) => new Set(c.sections.map((s) => s.component)).size > 1);
    if (multiCompCourse) {
      const firstComp = multiCompCourse.sections[0].component;
      const otherCompSec = multiCompCourse.sections.find((s) => s.component !== firstComp);
      if (otherCompSec) {
        eightSelections.push({
          offeringId: multiCompCourse.offeringId,
          sectionId: otherCompSec.id,
        });
      }
    }
    const okSave = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draft1.id}/sections`,
      headers: { cookie },
      payload: { selections: eightSelections, expectedVersion: draft1.version },
    });
    expect(okSave.statusCode).toBe(200);
    expect(okSave.json().timetable.courseCount).toBe(8);

    // Concurrent stale version must return 409 Conflict
    const staleWrite = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draft1.id}/sections`,
      headers: { cookie },
      payload: { selections: eightSelections.slice(0, 2), expectedVersion: draft1.version },
    });
    expect(staleWrite.statusCode).toBe(409);

    // Unlimited ordered extras (10 extras outside timetable)
    const tenExtras = catalogueCourses.slice(10, 20).map((c) => ({ offeringId: c.offeringId }));
    const extrasRes = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draft1.id}/extras`,
      headers: { cookie },
      payload: { extras: tenExtras },
    });
    expect(extrasRes.statusCode).toBe(200);
    expect(extrasRes.json().timetable.extras).toHaveLength(10);

    // Start Registration: creates separate copy set as Main, preserves draft1 untouched
    const regStart = await app.inject({
      method: 'POST',
      url: '/api/timetables/start-registration',
      headers: { cookie },
      payload: { sourceDraftId: draft1.id },
    });
    expect(regStart.statusCode).toBe(201);
    const regCopy = regStart.json().timetable;
    expect(regCopy.id).not.toBe(draft1.id);
    expect(regCopy.isMain).toBe(true);
    expect(regCopy.isRegistrationCopy).toBe(true);
    expect(regCopy.sourceDraftId).toBe(draft1.id);
    expect(regCopy.selections).toHaveLength(eightSelections.length);

    // Mark first section registered
    const markRes = await app.inject({
      method: 'PATCH',
      url: `/api/timetables/${regCopy.id}/registrations`,
      headers: { cookie },
      payload: {
        updates: [{ sectionId: eightSelections[0].sectionId, isRegistered: true }],
      },
    });
    expect(markRes.statusCode).toBe(200);
    expect(markRes.json().timetable.registeredSectionCount).toBe(1);

    // Preserving confirmed registrations rejects dropping the registered section
    const dropLocked = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${regCopy.id}/sections`,
      headers: { cookie },
      payload: {
        selections: eightSelections.slice(1),
        preserveConfirmedRegistrations: true,
      },
    });
    expect(dropLocked.statusCode).toBe(409);

    // Pick a course with at least 2 sections of the same component (and preferably another independent component)
    const multiSameCompCourse = catalogueCourses.find((c) => {
      const counts = new Map<string, number>();
      for (const s of c.sections) {
        counts.set(s.component, (counts.get(s.component) ?? 0) + 1);
      }
      return Array.from(counts.values()).some((n) => n >= 2);
    });
    expect(multiSameCompCourse).toBeTruthy();

    const compBuckets = new Map<string, { id: number; sectionCode: string; component: string }[]>();
    for (const s of multiSameCompCourse!.sections) {
      const arr = compBuckets.get(s.component) ?? [];
      arr.push(s);
      compBuckets.set(s.component, arr);
    }
    const [dupComp, dupSecs] = Array.from(compBuckets.entries()).find(([, arr]) => arr.length >= 2)!;
    const otherComp = Array.from(compBuckets.entries()).find(([comp]) => comp !== dupComp)?.[1]?.[0];

    // Create two isolated drafts for duplicate-component, replacement, and registration-lock checks
    const draftARes = await app.inject({
      method: 'POST',
      url: '/api/timetables',
      headers: { cookie },
      payload: { name: 'Section Isolation A', makeMain: false },
    });
    const draftA = draftARes.json().timetable;

    const draftBRes = await app.inject({
      method: 'POST',
      url: '/api/timetables',
      headers: { cookie },
      payload: { name: 'Section Isolation B', makeMain: false },
    });
    const draftB = draftBRes.json().timetable;

    const initialDraftASelections = [
      { offeringId: multiSameCompCourse!.offeringId, sectionId: dupSecs[0].id },
      ...(otherComp
        ? [{ offeringId: multiSameCompCourse!.offeringId, sectionId: otherComp.id }]
        : []),
    ];
    const saveDraftA = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draftA.id}/sections`,
      headers: { cookie },
      payload: { selections: initialDraftASelections, expectedVersion: draftA.version },
    });
    expect(saveDraftA.statusCode).toBe(200);

    // Backend rejects duplicate sections of the same component without modifying existing draftA data
    const dupRes = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draftA.id}/sections`,
      headers: { cookie },
      payload: {
        selections: [
          { offeringId: multiSameCompCourse!.offeringId, sectionId: dupSecs[0].id },
          { offeringId: multiSameCompCourse!.offeringId, sectionId: dupSecs[1].id },
        ],
      },
    });
    expect(dupRes.statusCode).toBe(400);
    expect(dupRes.json().error).toBe('DUPLICATE_COMPONENT_SELECTION');

    // Draft A selections remain completely intact after rejected write, and Draft B remains empty/isolated
    const draftACheck = await app.inject({
      method: 'GET',
      url: `/api/timetables/${draftA.id}`,
      headers: { cookie },
    });
    expect(draftACheck.json().timetable.selections).toHaveLength(initialDraftASelections.length);

    const draftBCheck = await app.inject({
      method: 'GET',
      url: `/api/timetables/${draftB.id}`,
      headers: { cookie },
    });
    expect(draftBCheck.json().timetable.selections).toHaveLength(0);

    // Replacing dupSecs[0] -> dupSecs[1] in Draft A succeeds and leaves otherComp intact
    const replacedDraftASelections = [
      { offeringId: multiSameCompCourse!.offeringId, sectionId: dupSecs[1].id },
      ...(otherComp
        ? [{ offeringId: multiSameCompCourse!.offeringId, sectionId: otherComp.id }]
        : []),
    ];
    const replaceDraftA = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${draftA.id}/sections`,
      headers: { cookie },
      payload: { selections: replacedDraftASelections },
    });
    expect(replaceDraftA.statusCode).toBe(200);
    expect(replaceDraftA.json().timetable.selections.map((s: { sectionId: number }) => s.sectionId).sort()).toEqual(
      replacedDraftASelections.map((s) => s.sectionId).sort(),
    );

    // Registration mode lock: even without preserveConfirmedRegistrations flag, replacing a confirmed
    // registered section in a registration copy is blocked with 409 REGISTERED_SECTION_LOCKED
    const regLockRes = await app.inject({
      method: 'POST',
      url: '/api/timetables/start-registration',
      headers: { cookie },
      payload: { sourceDraftId: draftA.id, name: 'Reg Lock Check' },
    });
    const regLockTt = regLockRes.json().timetable;

    await app.inject({
      method: 'PATCH',
      url: `/api/timetables/${regLockTt.id}/registrations`,
      headers: { cookie },
      payload: { updates: [{ sectionId: dupSecs[1].id, isRegistered: true }] },
    });

    const replaceLockedAttempt = await app.inject({
      method: 'PUT',
      url: `/api/timetables/${regLockTt.id}/sections`,
      headers: { cookie },
      payload: {
        selections: [
          { offeringId: multiSameCompCourse!.offeringId, sectionId: dupSecs[0].id },
          ...(otherComp
            ? [{ offeringId: multiSameCompCourse!.offeringId, sectionId: otherComp.id }]
            : []),
        ],
      },
    });
    expect(replaceLockedAttempt.statusCode).toBe(409);
    expect(replaceLockedAttempt.json().error).toBe('REGISTERED_SECTION_LOCKED');

    // Audit helper confirms zero duplicate component selections exist across all persisted timetables
    expect(await findDuplicateComponentSelections(db)).toEqual([]);
  });

  it('enforces all social privacy levels, revokes access immediately, and never leaks emails/lists', async () => {
    const loginA = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250501@hyderabad.bits-pilani.ac.in' },
    });
    const cookieA = extractCookie(loginA.headers['set-cookie']);

    const loginB = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250502@hyderabad.bits-pilani.ac.in' },
    });
    const cookieB = extractCookie(loginB.headers['set-cookie']);

    // Setup B's timetables (main + draft)
    const bList = await app.inject({ method: 'GET', url: '/api/timetables', headers: { cookie: cookieB } });
    const bMainId = bList.json().timetables[0].id;
    await app.inject({
      method: 'POST',
      url: '/api/timetables',
      headers: { cookie: cookieB },
      payload: { name: 'Secret Draft', makeMain: false },
    });

    // Search B from A: assert email/batch/branch are NOT exposed
    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/social/search?q=5-0502',
      headers: { cookie: cookieA },
    });
    expect(searchRes.statusCode).toBe(200);
    const bPublic = searchRes.json().results[0];
    expect(bPublic.username).toBe('5-0502');
    expect(bPublic).not.toHaveProperty('email');
    expect(bPublic).not.toHaveProperty('admissionBatch');
    expect(bPublic).not.toHaveProperty('effectiveProgrammeCode');

    // Default privacy is 'followers', shareDrafts=false -> A cannot view B before following
    const profileB = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookieB } });
    expect(profileB.json().student.timetableVisibility).toBe('followers');
    expect(profileB.json().student.shareDrafts).toBe(false);

    const deny1 = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(deny1.statusCode).toBe(403);

    // A follows B (1-way): allowed under default 'followers', sharing ONLY main timetable
    await app.inject({ method: 'POST', url: '/api/social/follow/5-0502', headers: { cookie: cookieA } });
    const allowDefaultFollowers = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(allowDefaultFollowers.statusCode).toBe(200);
    expect(allowDefaultFollowers.json().timetables).toHaveLength(1);
    expect(allowDefaultFollowers.json().timetables[0].timetable.id).toBe(bMainId);

    // B enables shareDrafts=true -> A sees both main + draft
    await app.inject({
      method: 'PATCH',
      url: '/api/profile/settings',
      headers: { cookie: cookieB },
      payload: { shareDrafts: true },
    });
    const allowDrafts = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(allowDrafts.statusCode).toBe(200);
    expect(allowDrafts.json().timetables).toHaveLength(2);

    // B switches to 'mutuals', shareDrafts=false -> 1-way follow is now denied
    await app.inject({
      method: 'PATCH',
      url: '/api/profile/settings',
      headers: { cookie: cookieB },
      payload: { timetableVisibility: 'mutuals', shareDrafts: false },
    });
    const denyOneWayMutual = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(denyOneWayMutual.statusCode).toBe(403);

    // B follows A -> mutuals -> A has access to main timetable only
    await app.inject({ method: 'POST', url: '/api/social/follow/5-0501', headers: { cookie: cookieB } });
    const allowMutuals = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(allowMutuals.statusCode).toBe(200);
    expect(allowMutuals.json().timetables).toHaveLength(1);

    // B unfollows A -> immediate revocation on next read!
    await app.inject({ method: 'DELETE', url: '/api/social/follow/5-0501', headers: { cookie: cookieB } });
    const revokedAfterUnfollow = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(revokedAfterUnfollow.statusCode).toBe(403);

    // B sets 'nobody' -> denied even if mutual
    await app.inject({ method: 'POST', url: '/api/social/follow/5-0501', headers: { cookie: cookieB } });
    await app.inject({
      method: 'PATCH',
      url: '/api/profile/settings',
      headers: { cookie: cookieB },
      payload: { timetableVisibility: 'nobody' },
    });
    const nobodyRes = await app.inject({
      method: 'GET',
      url: '/api/social/students/5-0502/timetables',
      headers: { cookie: cookieA },
    });
    expect(nobodyRes.statusCode).toBe(403);

    // IDOR check: A cannot directly read or modify B's timetable via /api/timetables/:id
    const idorRead = await app.inject({
      method: 'GET',
      url: `/api/timetables/${bMainId}`,
      headers: { cookie: cookieA },
    });
    expect(idorRead.statusCode).toBe(403);
  });

  it('computes privacy-enforced friend section presence and course replacement swaps', async () => {
    const loginA = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250601@hyderabad.bits-pilani.ac.in' },
    });
    const cookieA = extractCookie(loginA.headers['set-cookie']);

    const loginB = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { email: 'f20250602@hyderabad.bits-pilani.ac.in' },
    });
    const cookieB = extractCookie(loginB.headers['set-cookie']);

    // Set displayName on B to test 5-char hint extraction and full-name / partial-name / 4-digit search
    await db.query(`UPDATE students SET display_name = 'Priya Nair' WHERE username = '5-0602'`);

    for (const q of ['Priya Nair', 'priy', 'NAIR', '0602', '5-0602']) {
      const searchMatch = await app.inject({
        method: 'GET',
        url: `/api/social/search?q=${encodeURIComponent(q)}`,
        headers: { cookie: cookieA },
      });
      expect(searchMatch.statusCode).toBe(200);
      const found = searchMatch.json().results.find((r: { username: string }) => r.username === '5-0602');
      expect(found).toBeTruthy();
      expect(found.displayName).toBe('Priya Nair');
      expect(found).not.toHaveProperty('email');
      expect(found).not.toHaveProperty('admissionBatch');
    }

    const courseWithSections = catalogueCourses.filter((c) => c.sections.length > 0);
    const c1 = courseWithSections[0];
    const c2 = courseWithSections[1];
    const c3 = courseWithSections[2];

    const aList = await app.inject({ method: 'GET', url: '/api/timetables', headers: { cookie: cookieA } });
    const aTtId = aList.json().timetables[0].id;
    await app.inject({
      method: 'PUT',
      url: `/api/timetables/${aTtId}/sections`,
      headers: { cookie: cookieA },
      payload: { selections: [{ offeringId: c1.offeringId, sectionId: c1.sections[0].id }] },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/timetables/${aTtId}/extras`,
      headers: { cookie: cookieA },
      payload: { extras: [{ offeringId: c2.offeringId }] },
    });

    const bList = await app.inject({ method: 'GET', url: '/api/timetables', headers: { cookie: cookieB } });
    const bTtId = bList.json().timetables[0].id;
    await app.inject({
      method: 'PUT',
      url: `/api/timetables/${bTtId}/sections`,
      headers: { cookie: cookieB },
      payload: { selections: [{ offeringId: c3.offeringId, sectionId: c3.sections[0].id }] },
    });

    // Mutual follow between A and B -> A is authorized under B's default 'followers' setting and counts as mutual
    await app.inject({ method: 'POST', url: '/api/social/follow/5-0602', headers: { cookie: cookieA } });
    await app.inject({ method: 'POST', url: '/api/social/follow/5-0601', headers: { cookie: cookieB } });

    const presRes = await app.inject({
      method: 'GET',
      url: '/api/social/section-presence',
      headers: { cookie: cookieA },
    });
    expect(presRes.statusCode).toBe(200);
    const pres = presRes.json();
    expect(pres.bySection[c3.sections[0].id]).toEqual({
      friendsCount: 1,
      mutualsCount: 1,
      hints: ['Priya'],
    });

    // Course swap for unavailable c1 should consider extra c2 and friend's course c3
    const swapRes = await app.inject({
      method: 'POST',
      url: `/api/timetables/${aTtId}/suggest-course-replacements`,
      headers: { cookie: cookieA },
      payload: { unavailableOfferingId: c1.offeringId },
    });
    expect(swapRes.statusCode).toBe(200);
    expect(swapRes.json().result.plans.length).toBeGreaterThan(0);

    // If B sets visibility to 'nobody', B disappears immediately from section-presence
    await app.inject({
      method: 'PATCH',
      url: '/api/profile/settings',
      headers: { cookie: cookieB },
      payload: { timetableVisibility: 'nobody' },
    });
    const presAfter = await app.inject({
      method: 'GET',
      url: '/api/social/section-presence',
      headers: { cookie: cookieA },
    });
    expect(presAfter.json().bySection[c3.sections[0].id]).toBeUndefined();
  });
});
