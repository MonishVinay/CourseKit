import { loadConfig } from '../config.js';
import { createDbPool, type DbPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { resolveEffectiveProgrammeCode, upsertStudentFromVerifiedEmail } from '../services/auth.js';
import { CatalogueCache } from '../services/catalogueCache.js';
import {
  createTimetable,
  replaceExtraCourses,
  replaceTimetableSelections,
  updateSectionRegistrationFlags,
} from '../services/timetables.js';

export async function seedDevelopmentData(db: DbPool): Promise<void> {
  const cache = new CatalogueCache();
  const active = await cache.getActive(db);
  if (!active) {
    throw new Error('Cannot seed students before importing an active semester catalogue.');
  }

  const pickSections = (
    courseCode: string,
    sectionCodes: string[],
  ): { offeringId: number; sectionId: number }[] => {
    const course = active.byCourseCode.get(courseCode);
    if (!course) return [];
    const items: { offeringId: number; sectionId: number }[] = [];
    for (const sc of sectionCodes) {
      const sec = course.sections.find((s) => s.sectionCode === sc) ?? course.sections[0];
      if (sec) items.push({ offeringId: course.offeringId, sectionId: sec.id });
    }
    return items;
  };

  const accounts: {
    email: string;
    displayName?: string;
    degreeType: 'single' | 'dual' | 'awaiting_dual';
    primary: string;
    secondary: string | null;
    sem: string;
    visibility: 'followers' | 'mutuals' | 'nobody';
    shareDrafts: boolean;
    onboarded: boolean;
  }[] = [
    {
      email: 'f20259047@hyderabad.bits-pilani.ac.in',
      displayName: 'Monish Kumar',
      degreeType: 'single',
      primary: 'A7',
      secondary: null,
      sem: '2-2',
      visibility: 'followers',
      shareDrafts: false,
      onboarded: true,
    },
    {
      email: 'f20249101@hyderabad.bits-pilani.ac.in',
      displayName: 'Aarav Sharma',
      degreeType: 'dual',
      primary: 'B3',
      secondary: 'A7',
      sem: '3-2',
      visibility: 'mutuals',
      shareDrafts: true,
      onboarded: true,
    },
    {
      email: 'f20249205@hyderabad.bits-pilani.ac.in',
      displayName: 'Riya Verma',
      degreeType: 'single',
      primary: 'AA',
      secondary: null,
      sem: '3-2',
      visibility: 'followers',
      shareDrafts: false,
      onboarded: true,
    },
    {
      email: 'f20239318@hyderabad.bits-pilani.ac.in',
      displayName: 'Kabir Nair',
      degreeType: 'single',
      primary: 'A3',
      secondary: null,
      sem: '4-2',
      visibility: 'nobody',
      shareDrafts: false,
      onboarded: true,
    },
    {
      email: 'f20259112@hyderabad.bits-pilani.ac.in',
      displayName: 'Ananya Iyer',
      degreeType: 'awaiting_dual',
      primary: 'B5',
      secondary: null,
      sem: '1-2',
      visibility: 'followers',
      shareDrafts: false,
      onboarded: true,
    },
    {
      email: 'f20249412@hyderabad.bits-pilani.ac.in',
      displayName: 'Dev Patel',
      degreeType: 'single',
      primary: 'A7',
      secondary: null,
      sem: '2-2',
      visibility: 'followers',
      shareDrafts: false,
      onboarded: false,
    },
  ];

  const byUsername = new Map<string, string>();

  for (const acc of accounts) {
    const st = await upsertStudentFromVerifiedEmail(db, {
      email: acc.email,
      emailVerified: true,
      displayName: acc.displayName ?? null,
    });
    byUsername.set(st.username, st.id);

    if (acc.onboarded) {
      const resolved = await resolveEffectiveProgrammeCode(
        db,
        acc.degreeType,
        acc.primary,
        acc.secondary,
      );
      await db.query(
        `UPDATE students
         SET degree_type = $1, primary_branch_code = $2, secondary_branch_code = $3,
             effective_programme_code = $4, current_semester = $5,
             onboarding_completed = TRUE, timetable_visibility = $6, share_drafts = $7
         WHERE id = $8`,
        [
          acc.degreeType,
          resolved.primaryBranchCode,
          resolved.secondaryBranchCode,
          resolved.effectiveProgrammeCode,
          acc.sem,
          acc.visibility,
          acc.shareDrafts,
          st.id,
        ],
      );
    }
  }

  // Seed extra discoverable campus peers
  for (let i = 1; i <= 12; i++) {
    const num = String(9200 + i).padStart(4, '0');
    const st = await upsertStudentFromVerifiedEmail(db, {
      email: `f2025${num}@hyderabad.bits-pilani.ac.in`,
      emailVerified: true,
    });
    await db.query(
      `UPDATE students
       SET degree_type = 'single', primary_branch_code = 'A7', effective_programme_code = 'A7',
           current_semester = '2-2', onboarding_completed = TRUE
       WHERE id = $1`,
      [st.id],
    );
  }

  // Seed social graph
  const uMain = byUsername.get('5-9047')!;
  const uMutual = byUsername.get('4-9101')!;
  const uFollowOnly = byUsername.get('4-9205')!;
  const uPrivate = byUsername.get('3-9318')!;
  const uAwaiting = byUsername.get('5-9112')!;

  const followPairs: [string, string][] = [
    [uMain, uMutual],
    [uMutual, uMain], // mutual
    [uMain, uFollowOnly], // one-way (5-9047 follows 4-9205)
    [uAwaiting, uMain], // one-way (5-9112 follows 5-9047)
    [uMain, uPrivate], // 5-9047 follows 3-9318, but 3-9318 has visibility = 'nobody'
  ];

  for (const [f1, f2] of followPairs) {
    await db.query(
      `INSERT INTO follows (follower_id, following_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [f1, f2],
    );
  }

  // Seed sample timetables for 5-0047 if none exist
  const existingTt = await db.query<{ id: string }>(
    `SELECT id FROM timetables WHERE student_id = $1 AND semester_id = $2`,
    [uMain, active.response.semester.id],
  );
  if (existingTt.rows.length === 0) {
    const mainTt = await createTimetable(db, uMain, active.response.semester.id, {
      name: '2-2 CS Primary Plan',
      makeMain: true,
    });
    const mainSelections = [
      ...pickSections('CS F211', ['L1', 'T1', 'P1']),
      ...pickSections('CS F212', ['L1', 'T1', 'P2']),
      ...pickSections('CS F241', ['L1', 'T1', 'P3']),
      ...pickSections('BITS F225', ['L1']),
    ];
    await replaceTimetableSelections(db, uMain, mainTt.id, mainSelections);
    if (mainSelections.length >= 2) {
      await updateSectionRegistrationFlags(db, uMain, mainTt.id, [
        { sectionId: mainSelections[0].sectionId, isRegistered: true },
        { sectionId: mainSelections[3].sectionId, isRegistered: true },
      ]);
    }
    const extra1 = active.byCourseCode.get('HSS F210');
    const extra2 = active.byCourseCode.get('MGTS F211');
    const extrasToAdd = [extra1, extra2]
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .map((x) => ({ offeringId: x.offeringId, note: 'Backup / HuEl option' }));
    if (extrasToAdd.length > 0) {
      await replaceExtraCourses(db, uMain, mainTt.id, extrasToAdd);
    }

    const altDraft = await createTimetable(db, uMain, active.response.semester.id, {
      name: 'Alternative Sections Backup',
      makeMain: false,
    });
    await replaceTimetableSelections(db, uMain, altDraft.id, [
      ...pickSections('CS F211', ['L1', 'T2', 'P3']),
      ...pickSections('CS F212', ['L1', 'T2', 'P4']),
      ...pickSections('CS F241', ['L2', 'T2', 'P1']),
    ]);
  }

  // Seed sample timetables for 4-9101 (mutual friend with overlapping CS courses & registered flags)
  const existingMutualTt = await db.query<{ id: string }>(
    `SELECT id FROM timetables WHERE student_id = $1 AND semester_id = $2`,
    [uMutual, active.response.semester.id],
  );
  if (existingMutualTt.rows.length === 0) {
    const mutualMain = await createTimetable(db, uMutual, active.response.semester.id, {
      name: 'Dual Sem 3-2 Main',
      makeMain: true,
    });
    const mutualSelections = [
      ...pickSections('CS F211', ['L1', 'T2', 'P3']), // shares L1 with 5-9047, different T/P
      ...pickSections('CS F241', ['L1', 'T1', 'P5']), // shares exact L1 + T1!
      ...pickSections('CS F212', ['L1', 'T2', 'P4']),
      ...pickSections('ECON F341', ['L1', 'T1']),
      ...pickSections('ECON F342', ['L1']),
    ];
    await replaceTimetableSelections(db, uMutual, mutualMain.id, mutualSelections);
    if (mutualSelections.length >= 4) {
      await updateSectionRegistrationFlags(db, uMutual, mutualMain.id, [
        { sectionId: mutualSelections[0].sectionId, isRegistered: true },
        { sectionId: mutualSelections[3].sectionId, isRegistered: true },
      ]);
    }
    const mutualDraft = await createTimetable(db, uMutual, active.response.semester.id, {
      name: 'Backup Elective Mix',
      makeMain: false,
    });
    await replaceTimetableSelections(db, uMutual, mutualDraft.id, [
      ...pickSections('CS F303', ['L1', 'T1', 'P1']),
    ]);
  }

  // Seed sample timetable for 4-9205 (followers visibility)
  const existingFollowOnlyTt = await db.query<{ id: string }>(
    `SELECT id FROM timetables WHERE student_id = $1 AND semester_id = $2`,
    [uFollowOnly, active.response.semester.id],
  );
  if (existingFollowOnlyTt.rows.length === 0) {
    const tt = await createTimetable(db, uFollowOnly, active.response.semester.id, {
      name: 'ECE 3-2 Plan',
      makeMain: true,
    });
    await replaceTimetableSelections(db, uFollowOnly, tt.id, [
      ...pickSections('ECE F341', ['L1', 'T1', 'P1']),
      ...pickSections('ECE F343', ['L1', 'T1']),
    ]);
  }
}

async function main() {
  const config = loadConfig();
  if (config.nodeEnv === 'production') {
    throw new Error('Development seed script cannot be run when NODE_ENV=production.');
  }

  const db = createDbPool(config.databaseUrl, config.repoRoot);
  try {
    await runMigrations(db);
    await seedDevelopmentData(db);
    console.log('Development seed data populated successfully.');
  } finally {
    await db.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('seed.ts')) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
