import {
  MAX_TIMETABLE_COURSES,
  type ExtraCourseItem,
  type TimetableDetail,
  type TimetableSelectionItem,
  type TimetableSummary,
} from '@coursekit/shared';
import crypto from 'node:crypto';
import type { DbClient, DbPool } from '../db/client.js';
import { AppError } from './auth.js';

interface TimetableSummaryRow {
  id: string;
  student_id: string;
  semester_id: number;
  name: string;
  is_main: boolean;
  is_registration_copy: boolean;
  source_draft_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  course_count: string | number;
  section_count: string | number;
  registered_section_count: string | number;
  extra_count: string | number;
}

function mapSummaryRow(r: TimetableSummaryRow): TimetableSummary {
  return {
    id: r.id,
    studentId: r.student_id,
    semesterId: r.semester_id,
    name: r.name,
    isMain: r.is_main,
    isRegistrationCopy: r.is_registration_copy,
    sourceDraftId: r.source_draft_id,
    version: Number(r.version),
    courseCount: Number(r.course_count ?? 0),
    sectionCount: Number(r.section_count ?? 0),
    registeredSectionCount: Number(r.registered_section_count ?? 0),
    extraCount: Number(r.extra_count ?? 0),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function listStudentTimetables(
  db: DbClient,
  studentId: string,
  semesterId: number,
): Promise<TimetableSummary[]> {
  const res = await db.query<TimetableSummaryRow>(
    `SELECT t.id, t.student_id, t.semester_id, t.name, t.is_main, t.is_registration_copy,
            t.source_draft_id, t.version, t.created_at, t.updated_at,
            (SELECT COUNT(DISTINCT ts.offering_id) FROM timetable_sections ts WHERE ts.timetable_id = t.id) AS course_count,
            (SELECT COUNT(*) FROM timetable_sections ts WHERE ts.timetable_id = t.id) AS section_count,
            (SELECT COUNT(*) FROM timetable_sections ts WHERE ts.timetable_id = t.id AND ts.is_registered = TRUE) AS registered_section_count,
            (SELECT COUNT(*) FROM timetable_extra_courses te WHERE te.timetable_id = t.id) AS extra_count
     FROM timetables t
     WHERE t.student_id = $1 AND t.semester_id = $2
     ORDER BY t.is_main DESC, t.is_registration_copy DESC, t.updated_at DESC, t.created_at ASC`,
    [studentId, semesterId],
  );
  return res.rows.map(mapSummaryRow);
}

export async function getTimetableDetailForOwner(
  db: DbClient,
  timetableId: string,
  studentId: string,
): Promise<TimetableDetail> {
  const headRes = await db.query<TimetableSummaryRow>(
    `SELECT t.id, t.student_id, t.semester_id, t.name, t.is_main, t.is_registration_copy,
            t.source_draft_id, t.version, t.created_at, t.updated_at,
            0 AS course_count, 0 AS section_count, 0 AS registered_section_count, 0 AS extra_count
     FROM timetables t
     WHERE t.id = $1`,
    [timetableId],
  );

  if (headRes.rows.length === 0) {
    throw new AppError(404, 'TIMETABLE_NOT_FOUND', 'Timetable not found.');
  }

  const head = headRes.rows[0];
  if (head.student_id !== studentId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this timetable.');
  }

  return loadTimetableChildren(db, head);
}

export async function loadTimetableChildren(
  db: DbClient,
  head: TimetableSummaryRow,
): Promise<TimetableDetail> {
  const secRes = await db.query<{
    offering_id: number;
    section_id: number;
    is_registered: boolean;
    registered_at: string | null;
  }>(
    `SELECT offering_id, section_id, is_registered, registered_at
     FROM timetable_sections
     WHERE timetable_id = $1
     ORDER BY offering_id ASC, section_id ASC`,
    [head.id],
  );

  const extraRes = await db.query<{
    offering_id: number;
    position: number;
    note: string | null;
  }>(
    `SELECT offering_id, position, note
     FROM timetable_extra_courses
     WHERE timetable_id = $1
     ORDER BY position ASC`,
    [head.id],
  );

  const selections: TimetableSelectionItem[] = secRes.rows.map((r) => ({
    offeringId: r.offering_id,
    sectionId: r.section_id,
    isRegistered: r.is_registered,
    registeredAt: r.registered_at ? new Date(r.registered_at).toISOString() : null,
  }));

  const extras: ExtraCourseItem[] = extraRes.rows.map((r) => ({
    offeringId: r.offering_id,
    position: r.position,
    note: r.note,
  }));

  const distinctCourses = new Set(selections.map((s) => s.offeringId)).size;

  return {
    id: head.id,
    studentId: head.student_id,
    semesterId: head.semester_id,
    name: head.name,
    isMain: head.is_main,
    isRegistrationCopy: head.is_registration_copy,
    sourceDraftId: head.source_draft_id,
    version: Number(head.version),
    courseCount: distinctCourses,
    sectionCount: selections.length,
    registeredSectionCount: selections.filter((s) => s.isRegistered).length,
    extraCount: extras.length,
    createdAt: new Date(head.created_at).toISOString(),
    updatedAt: new Date(head.updated_at).toISOString(),
    selections,
    extras,
  };
}

export async function createTimetable(
  db: DbPool,
  studentId: string,
  semesterId: number,
  params: { name: string; makeMain?: boolean },
): Promise<TimetableDetail> {
  const cleanName = params.name.trim();
  if (!cleanName) {
    throw new AppError(400, 'INVALID_NAME', 'Timetable name cannot be empty.');
  }

  return db.transaction(async (tx) => {
    const existingMain = await tx.query<{ id: string }>(
      `SELECT id FROM timetables WHERE student_id = $1 AND semester_id = $2 AND is_main = TRUE LIMIT 1`,
      [studentId, semesterId],
    );
    const shouldBeMain = params.makeMain ?? existingMain.rows.length === 0;

    if (shouldBeMain && existingMain.rows.length > 0) {
      await tx.query(
        `UPDATE timetables SET is_main = FALSE, updated_at = NOW() WHERE student_id = $1 AND semester_id = $2 AND is_main = TRUE`,
        [studentId, semesterId],
      );
    }

    const id = crypto.randomUUID();
    await tx.query(
      `INSERT INTO timetables (id, student_id, semester_id, name, is_main, is_registration_copy, version)
       VALUES ($1, $2, $3, $4, $5, FALSE, 1)`,
      [id, studentId, semesterId, cleanName, shouldBeMain],
    );

    return getTimetableDetailForOwner(tx, id, studentId);
  });
}

export async function ensureDefaultTimetable(
  db: DbPool,
  studentId: string,
  semesterId: number,
): Promise<TimetableSummary[]> {
  const list = await listStudentTimetables(db, studentId, semesterId);
  if (list.length > 0) return list;

  await createTimetable(db, studentId, semesterId, {
    name: 'Draft 1',
    makeMain: true,
  });
  return listStudentTimetables(db, studentId, semesterId);
}

export async function duplicateTimetable(
  db: DbPool,
  studentId: string,
  sourceId: string,
  newName?: string,
): Promise<TimetableDetail> {
  return db.transaction(async (tx) => {
    const source = await getTimetableDetailForOwner(tx, sourceId, studentId);
    const copyName = (newName?.trim() || `${source.name} (Copy)`).slice(0, 80);
    const newId = crypto.randomUUID();

    await tx.query(
      `INSERT INTO timetables (id, student_id, semester_id, name, is_main, is_registration_copy, source_draft_id, version)
       VALUES ($1, $2, $3, $4, FALSE, FALSE, $5, 1)`,
      [newId, studentId, source.semesterId, copyName, source.id],
    );

    for (const sel of source.selections) {
      await tx.query(
        `INSERT INTO timetable_sections (timetable_id, offering_id, section_id, is_registered, registered_at)
         VALUES ($1, $2, $3, FALSE, NULL)`,
        [newId, sel.offeringId, sel.sectionId],
      );
    }

    for (const ext of source.extras) {
      await tx.query(
        `INSERT INTO timetable_extra_courses (timetable_id, offering_id, position, note)
         VALUES ($1, $2, $3, $4)`,
        [newId, ext.offeringId, ext.position, ext.note ?? null],
      );
    }

    return getTimetableDetailForOwner(tx, newId, studentId);
  });
}

export async function updateTimetableMeta(
  db: DbPool,
  studentId: string,
  timetableId: string,
  params: { name?: string; isMain?: boolean; expectedVersion?: number },
): Promise<TimetableDetail> {
  return db.transaction(async (tx) => {
    const current = await tx.query<{
      id: string;
      student_id: string;
      semester_id: number;
      name: string;
      is_main: boolean;
      version: number;
    }>(
      `SELECT id, student_id, semester_id, name, is_main, version FROM timetables WHERE id = $1 FOR UPDATE`,
      [timetableId],
    );

    if (current.rows.length === 0) {
      throw new AppError(404, 'TIMETABLE_NOT_FOUND', 'Timetable not found.');
    }
    const row = current.rows[0];
    if (row.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this timetable.');
    }

    if (params.expectedVersion !== undefined && Number(row.version) !== params.expectedVersion) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Timetable was modified concurrently. Please reload the latest state.',
        { latestVersion: Number(row.version) },
      );
    }

    if (params.isMain === true && !row.is_main) {
      await tx.query(
        `UPDATE timetables SET is_main = FALSE, updated_at = NOW()
         WHERE student_id = $1 AND semester_id = $2 AND is_main = TRUE`,
        [studentId, row.semester_id],
      );
    }

    const nextName = params.name !== undefined ? params.name.trim() : row.name;
    if (!nextName) {
      throw new AppError(400, 'INVALID_NAME', 'Timetable name cannot be empty.');
    }
    const nextMain = params.isMain !== undefined ? params.isMain : row.is_main;

    await tx.query(
      `UPDATE timetables
       SET name = $1, is_main = $2, version = version + 1, updated_at = NOW()
       WHERE id = $3`,
      [nextName, nextMain, timetableId],
    );

    return getTimetableDetailForOwner(tx, timetableId, studentId);
  });
}

export async function deleteTimetable(
  db: DbPool,
  studentId: string,
  timetableId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      student_id: string;
      semester_id: number;
      is_main: boolean;
    }>(`SELECT id, student_id, semester_id, is_main FROM timetables WHERE id = $1 FOR UPDATE`, [
      timetableId,
    ]);

    if (res.rows.length === 0) {
      throw new AppError(404, 'TIMETABLE_NOT_FOUND', 'Timetable not found.');
    }
    const row = res.rows[0];
    if (row.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this timetable.');
    }

    await tx.query('DELETE FROM timetables WHERE id = $1', [timetableId]);

    // If the deleted timetable was main, promote the most recently updated remaining one
    if (row.is_main) {
      const nextRes = await tx.query<{ id: string }>(
        `SELECT id FROM timetables
         WHERE student_id = $1 AND semester_id = $2
         ORDER BY updated_at DESC
         LIMIT 1`,
        [studentId, row.semester_id],
      );
      if (nextRes.rows.length > 0) {
        await tx.query('UPDATE timetables SET is_main = TRUE WHERE id = $1', [nextRes.rows[0].id]);
      }
    }
  });
}

export async function replaceTimetableSelections(
  db: DbPool,
  studentId: string,
  timetableId: string,
  selections: { offeringId: number; sectionId: number }[],
  options: { expectedVersion?: number; preserveConfirmedRegistrations?: boolean } = {},
): Promise<TimetableDetail> {
  // Deduplicate by sectionId
  const dedupedMap = new Map<number, { offeringId: number; sectionId: number }>();
  for (const s of selections) {
    dedupedMap.set(s.sectionId, s);
  }
  const deduped = Array.from(dedupedMap.values());

  const distinctOfferings = new Set(deduped.map((s) => s.offeringId));
  if (distinctOfferings.size > MAX_TIMETABLE_COURSES) {
    throw new AppError(
      400,
      'MAX_COURSES_EXCEEDED',
      `A timetable can contain at most ${MAX_TIMETABLE_COURSES} distinct courses. Move additional courses to your Extra Courses list.`,
    );
  }

  return db.transaction(async (tx) => {
    const ttRes = await tx.query<{
      id: string;
      student_id: string;
      semester_id: number;
      is_registration_copy: boolean;
      version: number;
    }>(
      `SELECT id, student_id, semester_id, is_registration_copy, version
       FROM timetables WHERE id = $1 FOR UPDATE`,
      [timetableId],
    );

    if (ttRes.rows.length === 0) {
      throw new AppError(404, 'TIMETABLE_NOT_FOUND', 'Timetable not found.');
    }
    const tt = ttRes.rows[0];
    if (tt.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this timetable.');
    }

    if (
      options.expectedVersion !== undefined &&
      Number(tt.version) !== options.expectedVersion
    ) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Timetable was updated in another session/tab. Reloaded latest state.',
        { latestVersion: Number(tt.version) },
      );
    }

    // Validate all requested sections belong to the timetable's semester and stated offering,
    // and enforce at most one section per component type (lecture, tutorial, practical) per course.
    if (deduped.length > 0) {
      const secIds = deduped.map((d) => d.sectionId);
      const validSecs = await tx.query<{
        id: number;
        offering_id: number;
        component: 'lecture' | 'tutorial' | 'practical';
      }>(
        `SELECT s.id, s.offering_id, s.component
         FROM sections s
         JOIN course_offerings co ON co.id = s.offering_id
         WHERE co.semester_id = $1 AND s.id = ANY($2::int[])`,
        [tt.semester_id, secIds],
      );
      const validMap = new Map(
        validSecs.rows.map((r) => [r.id, { offeringId: r.offering_id, component: r.component }]),
      );
      const seenCourseComponents = new Map<string, number>();

      for (const item of deduped) {
        const secMeta = validMap.get(item.sectionId);
        if (!secMeta || secMeta.offeringId !== item.offeringId) {
          throw new AppError(
            400,
            'INVALID_SECTION',
            `Section ${item.sectionId} does not belong to offering ${item.offeringId} in this semester.`,
          );
        }

        const compKey = `${item.offeringId}:${secMeta.component}`;
        if (seenCourseComponents.has(compKey)) {
          throw new AppError(
            400,
            'DUPLICATE_COMPONENT_SELECTION',
            `Only one ${secMeta.component} section may be selected per course. Replace the existing ${secMeta.component} section instead.`,
          );
        }
        seenCourseComponents.set(compKey, item.sectionId);
      }
    }

    // Check existing registrations
    const existingRes = await tx.query<{
      section_id: number;
      is_registered: boolean;
      registered_at: string | null;
    }>(
      `SELECT section_id, is_registered, registered_at FROM timetable_sections WHERE timetable_id = $1`,
      [timetableId],
    );
    const existingMap = new Map(existingRes.rows.map((r) => [r.section_id, r]));

    // Ensure confirmed registered sections cannot be removed or replaced in registration mode
    // (or whenever preserveConfirmedRegistrations / any confirmed registration is present)
    const nextSet = new Set(deduped.map((d) => d.sectionId));
    for (const prev of existingRes.rows) {
      if (
        prev.is_registered &&
        !nextSet.has(prev.section_id) &&
        (options.preserveConfirmedRegistrations || tt.is_registration_copy || prev.is_registered)
      ) {
        throw new AppError(
          409,
          'REGISTERED_SECTION_LOCKED',
          'Confirmed registered sections cannot be removed or replaced during registration. Unmark the registration first if intentional.',
        );
      }
    }

    await tx.query('DELETE FROM timetable_sections WHERE timetable_id = $1', [timetableId]);

    for (const item of deduped) {
      const prev = existingMap.get(item.sectionId);
      const isReg = prev?.is_registered ?? false;
      const regAt = isReg ? prev?.registered_at ?? new Date().toISOString() : null;
      await tx.query(
        `INSERT INTO timetable_sections (timetable_id, offering_id, section_id, is_registered, registered_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [timetableId, item.offeringId, item.sectionId, isReg, regAt],
      );
    }

    await tx.query(
      `UPDATE timetables SET version = version + 1, updated_at = NOW() WHERE id = $1`,
      [timetableId],
    );

    return getTimetableDetailForOwner(tx, timetableId, studentId);
  });
}

export async function replaceExtraCourses(
  db: DbPool,
  studentId: string,
  timetableId: string,
  extras: { offeringId: number; note?: string | null }[],
  expectedVersion?: number,
): Promise<TimetableDetail> {
  // Deduplicate preserving order
  const seen = new Set<number>();
  const ordered: { offeringId: number; note: string | null }[] = [];
  for (const e of extras) {
    if (!seen.has(e.offeringId)) {
      seen.add(e.offeringId);
      ordered.push({ offeringId: e.offeringId, note: e.note ?? null });
    }
  }

  return db.transaction(async (tx) => {
    const ttRes = await tx.query<{
      id: string;
      student_id: string;
      semester_id: number;
      version: number;
    }>(`SELECT id, student_id, semester_id, version FROM timetables WHERE id = $1 FOR UPDATE`, [
      timetableId,
    ]);

    if (ttRes.rows.length === 0) {
      throw new AppError(404, 'TIMETABLE_NOT_FOUND', 'Timetable not found.');
    }
    const tt = ttRes.rows[0];
    if (tt.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this timetable.');
    }

    if (expectedVersion !== undefined && Number(tt.version) !== expectedVersion) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Timetable was modified concurrently. Please reload the latest state.',
        { latestVersion: Number(tt.version) },
      );
    }

    if (ordered.length > 0) {
      const offIds = ordered.map((o) => o.offeringId);
      const validOff = await tx.query<{ id: number }>(
        `SELECT id FROM course_offerings WHERE semester_id = $1 AND id = ANY($2::int[])`,
        [tt.semester_id, offIds],
      );
      const validSet = new Set(validOff.rows.map((r) => r.id));
      for (const o of ordered) {
        if (!validSet.has(o.offeringId)) {
          throw new AppError(
            400,
            'INVALID_OFFERING',
            `Course offering ${o.offeringId} is not available in this semester.`,
          );
        }
      }
    }

    await tx.query('DELETE FROM timetable_extra_courses WHERE timetable_id = $1', [timetableId]);
    for (let i = 0; i < ordered.length; i++) {
      await tx.query(
        `INSERT INTO timetable_extra_courses (timetable_id, offering_id, position, note)
         VALUES ($1, $2, $3, $4)`,
        [timetableId, ordered[i].offeringId, i, ordered[i].note],
      );
    }

    await tx.query(
      `UPDATE timetables SET version = version + 1, updated_at = NOW() WHERE id = $1`,
      [timetableId],
    );

    return getTimetableDetailForOwner(tx, timetableId, studentId);
  });
}

export async function startRegistrationFromDraft(
  db: DbPool,
  studentId: string,
  semesterId: number,
  sourceDraftId: string,
  customName?: string,
): Promise<TimetableDetail> {
  return db.transaction(async (tx) => {
    const source = await getTimetableDetailForOwner(tx, sourceDraftId, studentId);
    if (source.semesterId !== semesterId) {
      throw new AppError(400, 'SEMESTER_MISMATCH', 'Source draft is not for the active semester.');
    }

    const regName = (customName?.trim() || `Registration — ${source.name}`).slice(0, 80);
    const regId = crypto.randomUUID();

    // Clear existing main timetable flag for this student & semester
    await tx.query(
      `UPDATE timetables SET is_main = FALSE, updated_at = NOW()
       WHERE student_id = $1 AND semester_id = $2 AND is_main = TRUE`,
      [studentId, semesterId],
    );

    // Create new main registration copy while leaving sourceDraftId untouched
    await tx.query(
      `INSERT INTO timetables (id, student_id, semester_id, name, is_main, is_registration_copy, source_draft_id, version)
       VALUES ($1, $2, $3, $4, TRUE, TRUE, $5, 1)`,
      [regId, studentId, semesterId, regName, source.id],
    );

    for (const sel of source.selections) {
      await tx.query(
        `INSERT INTO timetable_sections (timetable_id, offering_id, section_id, is_registered, registered_at)
         VALUES ($1, $2, $3, FALSE, NULL)`,
        [regId, sel.offeringId, sel.sectionId],
      );
    }

    for (const ext of source.extras) {
      await tx.query(
        `INSERT INTO timetable_extra_courses (timetable_id, offering_id, position, note)
         VALUES ($1, $2, $3, $4)`,
        [regId, ext.offeringId, ext.position, ext.note ?? null],
      );
    }

    return getTimetableDetailForOwner(tx, regId, studentId);
  });
}

export async function updateSectionRegistrationFlags(
  db: DbPool,
  studentId: string,
  timetableId: string,
  updates: { sectionId: number; isRegistered: boolean }[],
  expectedVersion?: number,
): Promise<TimetableDetail> {
  return db.transaction(async (tx) => {
    const ttRes = await tx.query<{
      id: string;
      student_id: string;
      version: number;
    }>(`SELECT id, student_id, version FROM timetables WHERE id = $1 FOR UPDATE`, [timetableId]);

    if (ttRes.rows.length === 0) {
      throw new AppError(404, 'TIMETABLE_NOT_FOUND', 'Timetable not found.');
    }
    const tt = ttRes.rows[0];
    if (tt.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this timetable.');
    }

    if (expectedVersion !== undefined && Number(tt.version) !== expectedVersion) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Timetable was modified concurrently. Please reload the latest state.',
        { latestVersion: Number(tt.version) },
      );
    }

    for (const upd of updates) {
      const res = await tx.query(
        `UPDATE timetable_sections
         SET is_registered = $1,
             registered_at = CASE WHEN $1 THEN COALESCE(registered_at, NOW()) ELSE NULL END
         WHERE timetable_id = $2 AND section_id = $3`,
        [upd.isRegistered, timetableId, upd.sectionId],
      );
      if (res.rowCount === 0) {
        throw new AppError(
          400,
          'SECTION_NOT_IN_TIMETABLE',
          `Section ${upd.sectionId} is not selected in this timetable.`,
        );
      }
    }

    await tx.query(
      `UPDATE timetables SET version = version + 1, updated_at = NOW() WHERE id = $1`,
      [timetableId],
    );

    return getTimetableDetailForOwner(tx, timetableId, studentId);
  });
}

export interface DuplicateComponentRecord {
  timetableId: string;
  offeringId: number;
  component: 'lecture' | 'tutorial' | 'practical';
  sectionIds: number[];
}

/**
 * Non-destructive audit helper to detect any legacy timetables containing multiple
 * sections of the same component type for a course.
 */
export async function findDuplicateComponentSelections(
  db: DbClient,
): Promise<DuplicateComponentRecord[]> {
  const res = await db.query<{
    timetable_id: string;
    offering_id: number;
    component: 'lecture' | 'tutorial' | 'practical';
    section_ids: number[];
  }>(
    `SELECT ts.timetable_id, ts.offering_id, s.component,
            ARRAY_AGG(ts.section_id ORDER BY ts.section_id) AS section_ids
     FROM timetable_sections ts
     JOIN sections s ON s.id = ts.section_id
     GROUP BY ts.timetable_id, ts.offering_id, s.component
     HAVING COUNT(*) > 1`,
  );

  return res.rows.map((r) => ({
    timetableId: r.timetable_id,
    offeringId: r.offering_id,
    component: r.component,
    sectionIds: r.section_ids.map(Number),
  }));
}
