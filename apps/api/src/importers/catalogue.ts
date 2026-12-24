import { evaluateCourseExamStatus, parseExamNotation } from '@coursekit/shared';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import type { DbPool } from '../db/client.js';
import { extractJsonFromZipBuffer } from './zip.js';

const CatalogueSchema = z.object({
  schemaVersion: z.literal(1),
  source: z
    .object({
      filename: z.string().optional(),
      sha256: z.string().optional(),
    })
    .optional(),
  term: z.object({
    academicYear: z.string().min(1),
    semester: z.number().int().min(1).max(3),
    campus: z.string().min(1),
    timezone: z.string().default('Asia/Kolkata'),
  }),
  periods: z.array(
    z.object({
      number: z.number().int().min(1).max(12),
      start: z.string(),
      end: z.string(),
    }),
  ),
  dates: z.array(
    z.object({
      label: z.string(),
      date: z.string(),
      end: z.string().optional(),
    }),
  ),
  courses: z.array(
    z.object({
      code: z.string().min(1),
      computerCode: z.string().optional().nullable(),
      title: z.string().min(1),
      credits: z
        .object({
          lectureHours: z.number().int().min(0).nullable().optional().default(0),
          practicalHours: z.number().int().min(0).nullable().optional().default(0),
          tutorialHours: z.number().int().min(0).nullable().optional().default(0),
          selfStudyHours: z.number().int().min(0).nullable().optional().default(0),
          creditHours: z.number().int().min(0).nullable().optional().default(0),
          units: z.number().int().min(0).nullable().optional().default(0),
        })
        .nullable()
        .optional(),
      sections: z.array(
        z.object({
          code: z.string().min(1),
          component: z.enum(['lecture', 'tutorial', 'practical']),
          instructor: z.string().optional(),
          instructors: z.array(z.string()).optional(),
          meetings: z.array(
            z.object({
              room: z.string().nullable().optional().default('TBA'),
              days: z.array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'])),
              periods: z.array(z.number().int().min(1).max(12)),
              sourcePage: z.number().int().optional().nullable(),
            }),
          ),
        }),
      ),
      exams: z
        .object({
          midsemester: z
            .array(
              z.object({
                notation: z.string(),
                section: z.string().optional().nullable(),
                sourcePage: z.number().int().optional().nullable(),
              }),
            )
            .default([]),
          comprehensive: z
            .array(
              z.object({
                notation: z.string(),
                section: z.string().optional().nullable(),
                sourcePage: z.number().int().optional().nullable(),
              }),
            )
            .default([]),
        })
        .default({ midsemester: [], comprehensive: [] }),
      sourceRows: z
        .array(
          z.object({
            section: z.string().optional(),
            instructor: z.string().optional(),
          }),
        )
        .optional(),
    }),
  ),
});

export type RawCatalogueInput = z.infer<typeof CatalogueSchema>;

function extractInstructorsMap(course: RawCatalogueInput['courses'][number]): Map<string, string[]> {
  const map = new Map<string, string[]>();

  // 1. Direct section instructors if present in future catalogue schemas
  for (const sec of course.sections) {
    const list: string[] = [];
    if (sec.instructor) list.push(sec.instructor.trim());
    if (sec.instructors) list.push(...sec.instructors.map((s) => s.trim()));
    if (list.length > 0) {
      map.set(sec.code, Array.from(new Set(list.filter(Boolean))));
    }
  }

  // 2. sourceRows extraction (supports continuation rows inheriting prior section)
  if (course.sourceRows && course.sourceRows.length > 0) {
    let currentSection: string | null = null;
    for (const row of course.sourceRows) {
      if (row.section && row.section.trim()) {
        currentSection = row.section.trim();
      }
      if (row.instructor && row.instructor.trim() && currentSection) {
        const existing = map.get(currentSection) ?? [];
        const cleanInst = row.instructor.trim();
        if (!existing.includes(cleanInst)) {
          existing.push(cleanInst);
        }
        map.set(currentSection, existing);
      }
    }
  }

  return map;
}

export async function importCatalogueFromFile(
  db: DbPool,
  filePath: string,
  options: { setActive?: boolean } = {},
): Promise<{
  semesterId: number;
  semesterCode: string;
  coursesImported: number;
  sectionsImported: number;
}> {
  const buf = fs.readFileSync(filePath);
  const rawText = filePath.toLowerCase().endsWith('.zip')
    ? extractJsonFromZipBuffer(buf)
    : buf.toString('utf8');
  return importCatalogueFromBuffer(db, Buffer.from(rawText, 'utf8'), filePath, options);
}

export async function importCatalogueFromBuffer(
  db: DbPool,
  fileBuffer: Buffer,
  filename: string,
  options: { setActive?: boolean } = {},
): Promise<{
  semesterId: number;
  semesterCode: string;
  coursesImported: number;
  sectionsImported: number;
}> {
  const isZip =
    filename.toLowerCase().endsWith('.zip') ||
    (fileBuffer.length >= 4 && fileBuffer[0] === 0x50 && fileBuffer[1] === 0x4b);
  const jsonText = isZip ? extractJsonFromZipBuffer(fileBuffer) : fileBuffer.toString('utf8');
  const parsedJson = JSON.parse(jsonText);
  const catalogue = CatalogueSchema.parse(parsedJson);

  const normalizedYear = catalogue.term.academicYear.replace(/[\u2013\u2014]/g, '-');
  const semesterCode = `${normalizedYear}-S${catalogue.term.semester}`;
  const setActive = options.setActive ?? true;
  const sha256 =
    catalogue.source?.sha256 ?? crypto.createHash('sha256').update(jsonText).digest('hex');

  let semesterId = 0;
  let coursesImported = 0;
  let sectionsImported = 0;

  await db.transaction(async (tx) => {
    if (setActive) {
      await tx.query('UPDATE semesters SET is_active = FALSE WHERE is_active = TRUE');
    }

    const semRes = await tx.query<{ id: number }>(
      `INSERT INTO semesters
         (code, academic_year, semester_number, campus, timezone, periods_json, dates_json, source_filename, source_sha256, is_active, imported_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, NOW())
       ON CONFLICT (code) DO UPDATE SET
         academic_year = EXCLUDED.academic_year,
         semester_number = EXCLUDED.semester_number,
         campus = EXCLUDED.campus,
         timezone = EXCLUDED.timezone,
         periods_json = EXCLUDED.periods_json,
         dates_json = EXCLUDED.dates_json,
         source_filename = EXCLUDED.source_filename,
         source_sha256 = EXCLUDED.source_sha256,
         is_active = CASE WHEN $10 THEN TRUE ELSE semesters.is_active END,
         imported_at = NOW()
       RETURNING id`,
      [
        semesterCode,
        catalogue.term.academicYear,
        catalogue.term.semester,
        catalogue.term.campus,
        catalogue.term.timezone,
        JSON.stringify(catalogue.periods),
        JSON.stringify(catalogue.dates),
        catalogue.source?.filename ?? filename,
        sha256,
        setActive,
      ],
    );
    semesterId = semRes.rows[0].id;

    for (const c of catalogue.courses) {
      const courseRes = await tx.query<{ id: number }>(
        `INSERT INTO courses (code, title, computer_code, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (code) DO UPDATE SET
           title = EXCLUDED.title,
           computer_code = COALESCE(EXCLUDED.computer_code, courses.computer_code),
           updated_at = NOW()
         RETURNING id`,
        [c.code.trim(), c.title.trim(), c.computerCode ?? null],
      );
      const courseId = courseRes.rows[0].id;

      // Evaluate exam completeness and no-exam classification
      const midExams = c.exams.midsemester ?? [];
      const compExams = c.exams.comprehensive ?? [];
      const examStatus = evaluateCourseExamStatus({
        title: c.title.trim(),
        lectureHours: c.credits?.lectureHours ?? 0,
        practicalHours: c.credits?.practicalHours ?? 0,
        sections: c.sections.map((s) => ({ component: s.component, code: s.code })),
        exams: [
          ...midExams.map((e) => ({
            examType: 'midsemester' as const,
            section: e.section ?? null,
            notation: e.notation,
          })),
          ...compExams.map((e) => ({
            examType: 'comprehensive' as const,
            section: e.section ?? null,
            notation: e.notation,
          })),
        ],
      });
      const examInfoComplete = examStatus === 'complete';

      const offRes = await tx.query<{ id: number }>(
        `INSERT INTO course_offerings
           (semester_id, course_id, title, computer_code, lecture_hours, practical_hours,
            tutorial_hours, self_study_hours, credit_hours, units, exam_info_complete, exam_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (semester_id, course_id) DO UPDATE SET
           title = EXCLUDED.title,
           computer_code = EXCLUDED.computer_code,
           lecture_hours = EXCLUDED.lecture_hours,
           practical_hours = EXCLUDED.practical_hours,
           tutorial_hours = EXCLUDED.tutorial_hours,
           self_study_hours = EXCLUDED.self_study_hours,
           credit_hours = EXCLUDED.credit_hours,
           units = EXCLUDED.units,
           exam_info_complete = EXCLUDED.exam_info_complete,
           exam_status = EXCLUDED.exam_status
         RETURNING id`,
        [
          semesterId,
          courseId,
          c.title.trim(),
          c.computerCode ?? null,
          c.credits?.lectureHours ?? 0,
          c.credits?.practicalHours ?? 0,
          c.credits?.tutorialHours ?? 0,
          c.credits?.selfStudyHours ?? 0,
          c.credits?.creditHours ?? 0,
          c.credits?.units ?? 0,
          examInfoComplete,
          examStatus,
        ],
      );
      const offeringId = offRes.rows[0].id;
      coursesImported++;

      const instructorsMap = extractInstructorsMap(c);

      // Upsert sections by (offering_id, section_code) to preserve existing timetable references on re-import
      const activeSectionCodes: string[] = [];
      for (const sec of c.sections) {
        activeSectionCodes.push(sec.code);
        const instructors = instructorsMap.get(sec.code) ?? [];

        const secRes = await tx.query<{ id: number }>(
          `INSERT INTO sections (offering_id, section_code, component, instructors)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (offering_id, section_code) DO UPDATE SET
             component = EXCLUDED.component,
             instructors = EXCLUDED.instructors
           RETURNING id`,
          [offeringId, sec.code, sec.component, instructors],
        );
        const sectionId = secRes.rows[0].id;
        sectionsImported++;

        // Refresh meetings for this section
        await tx.query('DELETE FROM section_meetings WHERE section_id = $1', [sectionId]);
        for (const meeting of sec.meetings) {
          for (const day of meeting.days) {
            for (const period of meeting.periods) {
              await tx.query(
                `INSERT INTO section_meetings (section_id, day, period, room, source_page)
                 VALUES ($1, $2, $3, $4, $5)`,
                [sectionId, day, period, meeting.room ?? 'TBA', meeting.sourcePage ?? null],
              );
            }
          }
        }
      }

      // Remove obsolete sections if re-imported without them
      if (activeSectionCodes.length > 0) {
        await tx.query(
          `DELETE FROM sections WHERE offering_id = $1 AND NOT (section_code = ANY($2::text[]))`,
          [offeringId, activeSectionCodes],
        );
      }

      // Refresh exam slots for offering
      await tx.query('DELETE FROM exam_slots WHERE offering_id = $1', [offeringId]);
      for (const mid of midExams) {
        const parsed = parseExamNotation('midsemester', mid.notation);
        await tx.query(
          `INSERT INTO exam_slots
             (offering_id, exam_type, section_code, raw_notation, exam_date, start_minute, end_minute, slot_label, parse_ok, source_page)
           VALUES ($1, 'midsemester', $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            offeringId,
            mid.section ?? null,
            mid.notation,
            parsed.examDate,
            parsed.startMinute,
            parsed.endMinute,
            parsed.slotLabel,
            parsed.parseOk,
            mid.sourcePage ?? null,
          ],
        );
      }
      for (const comp of compExams) {
        const parsed = parseExamNotation('comprehensive', comp.notation);
        await tx.query(
          `INSERT INTO exam_slots
             (offering_id, exam_type, section_code, raw_notation, exam_date, start_minute, end_minute, slot_label, parse_ok, source_page)
           VALUES ($1, 'comprehensive', $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            offeringId,
            comp.section ?? null,
            comp.notation,
            parsed.examDate,
            parsed.startMinute,
            parsed.endMinute,
            parsed.slotLabel,
            parsed.parseOk,
            comp.sourcePage ?? null,
          ],
        );
      }
    }
  });

  return { semesterId, semesterCode, coursesImported, sectionsImported };
}
