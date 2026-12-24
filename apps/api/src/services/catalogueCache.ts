import {
  evaluateCourseExamStatus,
  type AcademicDateDef,
  type CatalogueCourse,
  type CatalogueResponse,
  type CatalogueSection,
  type ComponentType,
  type CourseExamStatus,
  type DayCode,
  type ExamSlot,
  type PeriodDef,
  type SectionMeeting,
} from '@coursekit/shared';
import crypto from 'node:crypto';
import type { DbPool } from '../db/client.js';

export interface CachedCatalogue {
  response: CatalogueResponse;
  etag: string;
  byOfferingId: Map<number, CatalogueCourse>;
  byCourseCode: Map<string, CatalogueCourse>;
}

export class CatalogueCache {
  private cached: CachedCatalogue | null = null;
  private loadingPromise: Promise<CachedCatalogue | null> | null = null;

  invalidate(): void {
    this.cached = null;
  }

  async getActive(db: DbPool): Promise<CachedCatalogue | null> {
    if (this.cached) return this.cached;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = this.loadFromDb(db).finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private async loadFromDb(db: DbPool): Promise<CachedCatalogue | null> {
    const semRes = await db.query<{
      id: number;
      code: string;
      academic_year: string;
      semester_number: number;
      campus: string;
      timezone: string;
      periods_json: PeriodDef[];
      dates_json: AcademicDateDef[];
      imported_at: string;
    }>(
      `SELECT id, code, academic_year, semester_number, campus, timezone, periods_json, dates_json, imported_at
       FROM semesters
       WHERE is_active = TRUE
       LIMIT 1`,
    );

    if (semRes.rows.length === 0) {
      return null;
    }

    const sem = semRes.rows[0];

    const offeringsRes = await db.query<{
      offering_id: number;
      course_id: number;
      code: string;
      title: string;
      computer_code: string | null;
      lecture_hours: number;
      practical_hours: number;
      tutorial_hours: number;
      self_study_hours: number;
      credit_hours: number;
      units: number;
      exam_info_complete: boolean;
      exam_status: CourseExamStatus;
    }>(
      `SELECT co.id AS offering_id, co.course_id, c.code, co.title, co.computer_code,
              co.lecture_hours, co.practical_hours, co.tutorial_hours, co.self_study_hours,
              co.credit_hours, co.units, co.exam_info_complete, co.exam_status
       FROM course_offerings co
       JOIN courses c ON c.id = co.course_id
       WHERE co.semester_id = $1
       ORDER BY c.code ASC`,
      [sem.id],
    );

    const sectionsRes = await db.query<{
      id: number;
      offering_id: number;
      section_code: string;
      component: ComponentType;
      instructors: string[];
    }>(
      `SELECT s.id, s.offering_id, s.section_code, s.component, s.instructors
       FROM sections s
       JOIN course_offerings co ON co.id = s.offering_id
       WHERE co.semester_id = $1
       ORDER BY s.offering_id ASC, s.section_code ASC`,
      [sem.id],
    );

    const meetingsRes = await db.query<{
      section_id: number;
      day: DayCode;
      period: number;
      room: string;
      source_page: number | null;
    }>(
      `SELECT m.section_id, m.day, m.period, m.room, m.source_page
       FROM section_meetings m
       JOIN sections s ON s.id = m.section_id
       JOIN course_offerings co ON co.id = s.offering_id
       WHERE co.semester_id = $1
       ORDER BY m.section_id ASC, m.id ASC`,
      [sem.id],
    );

    const examsRes = await db.query<{
      id: number;
      offering_id: number;
      exam_type: 'midsemester' | 'comprehensive';
      section_code: string | null;
      raw_notation: string;
      exam_date: string | null;
      start_minute: number | null;
      end_minute: number | null;
      slot_label: string | null;
      parse_ok: boolean;
    }>(
      `SELECT e.id, e.offering_id, e.exam_type, e.section_code, e.raw_notation,
              e.exam_date, e.start_minute, e.end_minute, e.slot_label, e.parse_ok
       FROM exam_slots e
       JOIN course_offerings co ON co.id = e.offering_id
       WHERE co.semester_id = $1
       ORDER BY e.offering_id ASC, e.exam_type ASC, e.id ASC`,
      [sem.id],
    );

    // Group meetings cleanly by (section_id, room, days) -> combined period arrays for compact UI display,
    // OR keep atomic day/period meetings. Notice atomic meetings (day, period, room) are super clean for grid & clash,
    // and we can store atomic meetings directly!
    const meetingsBySection = new Map<number, SectionMeeting[]>();
    for (const m of meetingsRes.rows) {
      const arr = meetingsBySection.get(m.section_id) ?? [];
      arr.push({
        day: m.day,
        period: m.period,
        room: m.room,
        sourcePage: m.source_page,
      });
      meetingsBySection.set(m.section_id, arr);
    }

    const sectionsByOffering = new Map<number, CatalogueSection[]>();
    for (const s of sectionsRes.rows) {
      const arr = sectionsByOffering.get(s.offering_id) ?? [];
      arr.push({
        id: s.id,
        offeringId: s.offering_id,
        sectionCode: s.section_code,
        component: s.component,
        instructors: s.instructors ?? [],
        meetings: meetingsBySection.get(s.id) ?? [],
      });
      sectionsByOffering.set(s.offering_id, arr);
    }

    const examsByOffering = new Map<number, ExamSlot[]>();
    for (const e of examsRes.rows) {
      const arr = examsByOffering.get(e.offering_id) ?? [];
      arr.push({
        id: e.id,
        offeringId: e.offering_id,
        examType: e.exam_type,
        sectionCode: e.section_code,
        rawNotation: e.raw_notation,
        examDate: e.exam_date,
        startMinute: e.start_minute,
        endMinute: e.end_minute,
        slotLabel: e.slot_label,
        parseOk: e.parse_ok,
      });
      examsByOffering.set(e.offering_id, arr);
    }

    const courses: CatalogueCourse[] = [];
    const byOfferingId = new Map<number, CatalogueCourse>();
    const byCourseCode = new Map<string, CatalogueCourse>();

    for (const o of offeringsRes.rows) {
      const sections = sectionsByOffering.get(o.offering_id) ?? [];
      const exams = examsByOffering.get(o.offering_id) ?? [];
      const examStatus = evaluateCourseExamStatus({
        title: o.title,
        lectureHours: o.lecture_hours,
        practicalHours: o.practical_hours,
        sections,
        exams,
      });
      const course: CatalogueCourse = {
        offeringId: o.offering_id,
        courseId: o.course_id,
        code: o.code,
        title: o.title,
        computerCode: o.computer_code,
        lectureHours: o.lecture_hours,
        practicalHours: o.practical_hours,
        tutorialHours: o.tutorial_hours,
        selfStudyHours: o.self_study_hours,
        creditHours: o.credit_hours,
        units: o.units,
        examInfoComplete: examStatus === 'complete',
        examStatus,
        sections,
        exams,
      };
      courses.push(course);
      byOfferingId.set(course.offeringId, course);
      byCourseCode.set(course.code, course);
    }

    const response: CatalogueResponse = {
      semester: {
        id: sem.id,
        code: sem.code,
        academicYear: sem.academic_year,
        semesterNumber: sem.semester_number,
        campus: sem.campus,
        timezone: sem.timezone,
        periods: sem.periods_json,
        dates: sem.dates_json,
      },
      courses,
    };

    const hash = crypto
      .createHash('sha1')
      .update(`${sem.id}:${sem.imported_at}:${courses.length}`)
      .digest('hex')
      .slice(0, 12);

    this.cached = {
      response,
      etag: `"cat-${sem.id}-${hash}"`,
      byOfferingId,
      byCourseCode,
    };

    return this.cached;
  }
}
