import type { ComponentType, CourseExamStatus } from './types.js';

export interface ParsedExamInfo {
  examDate: string | null; // "DD/MM" normalized
  startMinute: number | null;
  endMinute: number | null;
  slotLabel: string | null; // e.g., "FN" | "AN" | "09:30-11:00"
  parseOk: boolean;
}

function normalizeDayMonth(raw: string): string {
  const [d, m] = raw.split('/');
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}`;
}

/**
 * Parses midsemester notation such as:
 *   "09/10 - 9.30 - 11.00AM"
 *   "8/03 - 4.00 - 5.30PM"
 *   "08/03 - 09:30-11AM"
 *   "05/10 - 11.30 - 1.00PM"
 *   "05/10 - 11.30 - 1.00PM0" (known trailing typo in timetable PDF)
 *   "06/10 - 2.00 - 3.30PM"
 *
 * Parses comprehensive notation such as:
 *   "08/12 FN"
 *   "11/12 AN"
 */
export function parseExamNotation(
  examType: 'midsemester' | 'comprehensive',
  rawNotation: string,
): ParsedExamInfo {
  const cleaned = rawNotation.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { examDate: null, startMinute: null, endMinute: null, slotLabel: null, parseOk: false };
  }

  if (examType === 'comprehensive') {
    const compMatch = /^(\d{1,2}\/\d{1,2})\s+(FN|AN)$/i.exec(cleaned);
    if (compMatch) {
      const dateStr = normalizeDayMonth(compMatch[1]);
      const slot = compMatch[2].toUpperCase();
      if (slot === 'FN') {
        return {
          examDate: dateStr,
          startMinute: 9 * 60,
          endMinute: 12 * 60,
          slotLabel: 'FN',
          parseOk: true,
        };
      }
      return {
        examDate: dateStr,
        startMinute: 14 * 60,
        endMinute: 17 * 60,
        slotLabel: 'AN',
        parseOk: true,
      };
    }
  }

  // Handle midsemester (or explicit range comprehensive): "D/MM - H.MM - H(.MM)?(AM|PM)"
  const normalized = cleaned.replace(/(AM|PM)\d+$/i, '$1');
  const midMatch =
    /^(\d{1,2}\/\d{1,2})\s*-\s*(\d{1,2})[.:](\d{2})\s*-\s*(\d{1,2})(?:[.:](\d{2}))?\s*(AM|PM)$/i.exec(
      normalized,
    );
  if (!midMatch) {
    return { examDate: null, startMinute: null, endMinute: null, slotLabel: null, parseOk: false };
  }

  const examDate = normalizeDayMonth(midMatch[1]);
  const sHourRaw = Number.parseInt(midMatch[2], 10);
  const sMin = Number.parseInt(midMatch[3], 10);
  const eHourRaw = Number.parseInt(midMatch[4], 10);
  const eMin = midMatch[5] ? Number.parseInt(midMatch[5], 10) : 0;
  const meridiem = midMatch[6].toUpperCase();

  let endHour = eHourRaw;
  if (meridiem === 'PM' && endHour < 12) {
    endHour += 12;
  } else if (meridiem === 'AM' && endHour === 12) {
    endHour = 0;
  }

  // Determine start hour meridiem relative to end hour:
  // Examples: "11.30 - 1.00PM" -> 11:30 to 13:00; "2.00 - 3.30PM" -> 14:00 to 15:30; "9.30 - 11.00AM" -> 09:30 to 11:00
  let startHour = sHourRaw;
  if (meridiem === 'PM') {
    if (sHourRaw === 12) {
      startHour = 12;
    } else if (sHourRaw + 12 <= endHour) {
      startHour = sHourRaw + 12;
    } else {
      startHour = sHourRaw;
    }
  } else if (sHourRaw === 12) {
    startHour = 0;
  }

  const startMinute = startHour * 60 + sMin;
  const endMinute = endHour * 60 + eMin;

  if (startMinute >= endMinute) {
    return { examDate: null, startMinute: null, endMinute: null, slotLabel: null, parseOk: false };
  }

  const formatMin = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  return {
    examDate,
    startMinute,
    endMinute,
    slotLabel: `${formatMin(startMinute)}-${formatMin(endMinute)}`,
    parseOk: true,
  };
}

const NO_EXAM_TITLE_RE =
  /\b(PROJECT|THESIS|SEMINAR|INDEPENDENT STUDY|READING COURSE|PRACTICE|WORKSHOP|FITNESS|SPORTS|SOCIAL CONDUCT)\b/i;

export interface ExamClassificationInput {
  title: string;
  lectureHours: number;
  practicalHours: number;
  sections: { component: ComponentType; sectionCode?: string; code?: string }[];
  exams: {
    examType: 'midsemester' | 'comprehensive';
    sectionCode?: string | null;
    section?: string | null;
    rawNotation?: string;
    notation?: string;
    parseOk?: boolean;
  }[];
}

/**
 * Distinguishes courses that genuinely do not have scheduled exams
 * (Study/Lab/Design/Special Projects, Thesis, Seminars, Reading Courses,
 * Independent Study, pure practical Labs without lectures, and Sports/Wellness)
 * from courses whose exam schedule is missing or incomplete.
 */
export function isNoExamCourse(course: ExamClassificationInput): boolean {
  if (course.exams.length > 0) return false;
  const hasLectureSection = course.sections.some((s) => s.component === 'lecture');
  if (!hasLectureSection) return true;
  if (course.lectureHours === 0 && course.practicalHours === 0) return true;
  return NO_EXAM_TITLE_RE.test(course.title);
}

export function evaluateCourseExamStatus(course: ExamClassificationInput): CourseExamStatus {
  if (isNoExamCourse(course)) {
    return 'no_exam';
  }

  const lectureCodes = course.sections
    .filter((s) => s.component === 'lecture')
    .map((s) => s.sectionCode ?? s.code ?? '')
    .filter(Boolean);

  const checkType = (examType: 'midsemester' | 'comprehensive'): boolean => {
    const entries = course.exams.filter((e) => e.examType === examType);
    if (entries.length === 0) return false;
    const coversAllLectures =
      lectureCodes.length === 0 ||
      lectureCodes.every((lc) =>
        entries.some((e) => (e.sectionCode ?? e.section ?? null) === lc || (e.sectionCode ?? e.section ?? null) === null),
      );
    if (!coversAllLectures) return false;
    return entries.every((e) => {
      if (typeof e.parseOk === 'boolean') return e.parseOk;
      const raw = e.rawNotation ?? e.notation ?? '';
      return parseExamNotation(examType, raw).parseOk;
    });
  };

  return checkType('midsemester') && checkType('comprehensive') ? 'complete' : 'incomplete';
}
