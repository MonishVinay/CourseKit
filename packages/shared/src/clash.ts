import { evaluateCourseExamStatus } from './exams.js';
import {
  DAYS,
  MAX_TIMETABLE_COURSES,
  type CatalogueCourse,
  type CatalogueSection,
  type ClashAnalysis,
  type ClassClash,
  type CourseExamStatus,
  type DayCode,
  type ExamClash,
  type ExamScheduleEntry,
  type ExamScheduleSummary,
  type ExamSlot,
  type IncompleteExamWarning,
  type TimetableSelectionItem,
} from './types.js';

export function getCourseExamStatus(course: CatalogueCourse): CourseExamStatus {
  return course.examStatus ?? evaluateCourseExamStatus(course);
}

function resolveCourseExamSlots(
  course: CatalogueCourse,
  selectedSections: CatalogueSection[],
  examType: 'midsemester' | 'comprehensive',
): { slots: ExamSlot[]; missingReason: string | null } {
  const allOfType = course.exams.filter((e) => e.examType === examType);
  const label = examType === 'midsemester' ? 'mid-semester' : 'comprehensive';

  if (allOfType.length === 0) {
    return {
      slots: [],
      missingReason: `No ${label} exam schedule listed in the catalogue.`,
    };
  }

  const selectedLectures = selectedSections.filter((s) => s.component === 'lecture');
  const courseLectures = course.sections.filter((s) => s.component === 'lecture');

  if (selectedLectures.length > 0) {
    const matched: ExamSlot[] = [];
    const missingSecs: string[] = [];

    for (const lec of selectedLectures) {
      const exact = allOfType.filter(
        (e) => e.sectionCode === lec.sectionCode || e.sectionCode === null,
      );
      if (exact.length > 0) {
        matched.push(...exact);
      } else {
        missingSecs.push(lec.sectionCode);
      }
    }

    if (missingSecs.length > 0) {
      return {
        slots: matched,
        missingReason: `Missing ${label} exam entry for selected section ${missingSecs.join(', ')}.`,
      };
    }

    const unparsed = matched.filter((s) => !s.parseOk);
    if (unparsed.length > 0) {
      return {
        slots: matched,
        missingReason: `Unrecognized ${label} exam format: "${unparsed[0].rawNotation}".`,
      };
    }

    return { slots: matched, missingReason: null };
  }

  // No lecture section selected (e.g. only tutorial or practical selected):
  if (courseLectures.length <= 1) {
    const slot = allOfType[0];
    if (!slot.parseOk) {
      return {
        slots: [slot],
        missingReason: `Unrecognized ${label} exam format: "${slot.rawNotation}".`,
      };
    }
    return { slots: [slot], missingReason: null };
  }

  // Multiple lecture sections exist, student hasn't picked one:
  // If all lecture sections share the exact same exam slot, we can detect clashes with it,
  // while still noting no lecture section was picked if they differ.
  const distinctKeys = new Set(
    allOfType.map((s) => `${s.examDate ?? ''}|${s.startMinute ?? ''}|${s.endMinute ?? ''}`),
  );
  if (distinctKeys.size === 1 && allOfType.length === courseLectures.length && allOfType[0].parseOk) {
    return { slots: [allOfType[0]], missingReason: null };
  }

  return {
    slots: [],
    missingReason: `Select a lecture section to confirm ${label} exam timing.`,
  };
}

export function analyzeTimetable(
  selections: Pick<TimetableSelectionItem, 'offeringId' | 'sectionId'>[],
  catalogueByOfferingId: ReadonlyMap<number, CatalogueCourse>,
): ClashAnalysis {
  const byCourse = new Map<number, { course: CatalogueCourse; sections: CatalogueSection[] }>();
  const slotGrid = new Map<
    string,
    {
      day: DayCode;
      period: number;
      items: {
        offeringId: number;
        courseCode: string;
        sectionId: number;
        sectionCode: string;
        component: CatalogueSection['component'];
        room: string;
      }[];
    }
  >();

  for (const sel of selections) {
    const course = catalogueByOfferingId.get(sel.offeringId);
    if (!course) continue;
    const section = course.sections.find((s) => s.id === sel.sectionId);
    if (!section) continue;

    let entry = byCourse.get(course.offeringId);
    if (!entry) {
      entry = { course, sections: [] };
      byCourse.set(course.offeringId, entry);
    }
    if (!entry.sections.some((s) => s.id === section.id)) {
      entry.sections.push(section);
    }

    for (const meeting of section.meetings) {
      const key = `${meeting.day}:${meeting.period}`;
      let cell = slotGrid.get(key);
      if (!cell) {
        cell = { day: meeting.day, period: meeting.period, items: [] };
        slotGrid.set(key, cell);
      }
      cell.items.push({
        offeringId: course.offeringId,
        courseCode: course.code,
        sectionId: section.id,
        sectionCode: section.sectionCode,
        component: section.component,
        room: meeting.room,
      });
    }
  }

  const dayOrder = new Map<DayCode, number>(DAYS.map((d, i) => [d, i]));
  const classClashes: ClassClash[] = [];
  for (const cell of slotGrid.values()) {
    if (cell.items.length > 1) {
      classClashes.push(cell);
    }
  }
  classClashes.sort((a, b) => {
    const dDiff = (dayOrder.get(a.day) ?? 0) - (dayOrder.get(b.day) ?? 0);
    return dDiff !== 0 ? dDiff : a.period - b.period;
  });

  // Exam analysis
  interface ResolvedExam {
    offeringId: number;
    courseCode: string;
    slot: ExamSlot;
  }

  const midExams: ResolvedExam[] = [];
  const compExams: ResolvedExam[] = [];
  const incompleteExamWarnings: IncompleteExamWarning[] = [];

  for (const { course, sections } of byCourse.values()) {
    if (getCourseExamStatus(course) === 'no_exam' && course.exams.length === 0) {
      continue;
    }

    const midRes = resolveCourseExamSlots(course, sections, 'midsemester');
    const compRes = resolveCourseExamSlots(course, sections, 'comprehensive');

    for (const slot of midRes.slots) {
      if (slot.parseOk && slot.examDate && slot.startMinute !== null && slot.endMinute !== null) {
        midExams.push({ offeringId: course.offeringId, courseCode: course.code, slot });
      }
    }
    for (const slot of compRes.slots) {
      if (slot.parseOk && slot.examDate && slot.startMinute !== null && slot.endMinute !== null) {
        compExams.push({ offeringId: course.offeringId, courseCode: course.code, slot });
      }
    }

    if (midRes.missingReason || compRes.missingReason) {
      const reasons: string[] = [];
      if (midRes.missingReason) reasons.push(midRes.missingReason);
      if (compRes.missingReason) reasons.push(compRes.missingReason);
      incompleteExamWarnings.push({
        offeringId: course.offeringId,
        courseCode: course.code,
        missingMidsem: Boolean(midRes.missingReason),
        missingComprehensive: Boolean(compRes.missingReason),
        reasons,
      });
    }
  }

  const examClashes: ExamClash[] = [];

  const detectOverlaps = (
    examType: 'midsemester' | 'comprehensive',
    list: ResolvedExam[],
  ) => {
    const byDate = new Map<string, ResolvedExam[]>();
    for (const item of list) {
      const date = item.slot.examDate!;
      const arr = byDate.get(date) ?? [];
      arr.push(item);
      byDate.set(date, arr);
    }

    for (const [examDate, items] of byDate.entries()) {
      // Group overlapping intervals using sweep-line
      const sorted = [...items].sort(
        (a, b) => (a.slot.startMinute ?? 0) - (b.slot.startMinute ?? 0),
      );
      let activeGroup: ResolvedExam[] = [];
      let groupEnd = -1;

      const flushGroup = () => {
        // Distinct offerings in this overlapping window
        const distinctCourses = new Set(activeGroup.map((g) => g.offeringId));
        if (distinctCourses.size > 1) {
          const labels = Array.from(
            new Set(activeGroup.map((g) => g.slot.slotLabel ?? g.slot.rawNotation)),
          ).join(' / ');
          examClashes.push({
            examType,
            examDate,
            timeWindowLabel: labels,
            items: activeGroup.map((g) => ({
              offeringId: g.offeringId,
              courseCode: g.courseCode,
              sectionCode: g.slot.sectionCode,
              rawNotation: g.slot.rawNotation,
            })),
          });
        }
      };

      for (const ex of sorted) {
        const start = ex.slot.startMinute ?? 0;
        const end = ex.slot.endMinute ?? 0;
        if (activeGroup.length === 0) {
          activeGroup = [ex];
          groupEnd = end;
        } else if (start < groupEnd) {
          activeGroup.push(ex);
          if (end > groupEnd) groupEnd = end;
        } else {
          flushGroup();
          activeGroup = [ex];
          groupEnd = end;
        }
      }
      if (activeGroup.length > 0) {
        flushGroup();
      }
    }
  };

  detectOverlaps('midsemester', midExams);
  detectOverlaps('comprehensive', compExams);

  let totalUnits = 0;
  const missingComponentWarnings: {
    offeringId: number;
    courseCode: string;
    missingComponents: CatalogueSection['component'][];
  }[] = [];

  for (const { course, sections } of byCourse.values()) {
    totalUnits += course.units;
    const offeredComponents = new Set(course.sections.map((s) => s.component));
    const selectedComponents = new Set(sections.map((s) => s.component));
    const missingComponents = (['lecture', 'tutorial', 'practical'] as const).filter(
      (comp) => offeredComponents.has(comp) && !selectedComponents.has(comp),
    );
    if (missingComponents.length > 0) {
      missingComponentWarnings.push({
        offeringId: course.offeringId,
        courseCode: course.code,
        missingComponents,
      });
    }
  }

  return {
    distinctCourseCount: byCourse.size,
    totalUnits,
    classClashes,
    examClashes,
    incompleteExamWarnings,
    missingComponentWarnings,
    hasClashes: classClashes.length > 0 || examClashes.length > 0,
  };
}

/**
 * Predicts whether adding a candidate section to the current timetable selections
 * would cause a class timing clash or an examination clash with existing selections.
 */
export function previewSectionClash(
  currentSelections: Pick<TimetableSelectionItem, 'offeringId' | 'sectionId'>[],
  candidate: { offeringId: number; sectionId: number },
  catalogueByOfferingId: ReadonlyMap<number, CatalogueCourse>,
): {
  willClash: boolean;
  classClashes: {
    day: DayCode;
    period: number;
    withOfferingId: number;
    withCourseCode: string;
    withSectionId: number;
    withSectionCode: string;
    room: string;
  }[];
  examClashes: {
    examType: 'midsemester' | 'comprehensive';
    examDate: string;
    timeWindowLabel: string;
    withOfferingId: number;
    withCourseCode: string;
  }[];
} {
  if (currentSelections.some((s) => s.sectionId === candidate.sectionId)) {
    return { willClash: false, classClashes: [], examClashes: [] };
  }

  const candidateCourse = catalogueByOfferingId.get(candidate.offeringId);
  const candidateSection = candidateCourse?.sections.find((s) => s.id === candidate.sectionId);
  if (!candidateCourse || !candidateSection) {
    return { willClash: false, classClashes: [], examClashes: [] };
  }

  // Simulate replacing any existing section of the same (offeringId, component)
  const effectiveSelections = currentSelections.filter((sel) => {
    if (sel.offeringId !== candidate.offeringId) return true;
    const sec = candidateCourse.sections.find((s) => s.id === sel.sectionId);
    return sec?.component !== candidateSection.component;
  });

  // 1. Direct class slot clashes against remaining selections
  const slotOwnerMap = new Map<
    string,
    {
      offeringId: number;
      courseCode: string;
      sectionId: number;
      sectionCode: string;
      room: string;
    }[]
  >();

  for (const sel of effectiveSelections) {
    const course = catalogueByOfferingId.get(sel.offeringId);
    const sec = course?.sections.find((s) => s.id === sel.sectionId);
    if (!course || !sec) continue;
    for (const m of sec.meetings) {
      const k = `${m.day}:${m.period}`;
      const list = slotOwnerMap.get(k) ?? [];
      list.push({
        offeringId: course.offeringId,
        courseCode: course.code,
        sectionId: sec.id,
        sectionCode: sec.sectionCode,
        room: m.room,
      });
      slotOwnerMap.set(k, list);
    }
  }

  const classClashes: {
    day: DayCode;
    period: number;
    withOfferingId: number;
    withCourseCode: string;
    withSectionId: number;
    withSectionCode: string;
    room: string;
  }[] = [];

  for (const m of candidateSection.meetings) {
    const hits = slotOwnerMap.get(`${m.day}:${m.period}`) ?? [];
    for (const hit of hits) {
      classClashes.push({
        day: m.day,
        period: m.period,
        withOfferingId: hit.offeringId,
        withCourseCode: hit.courseCode,
        withSectionId: hit.sectionId,
        withSectionCode: hit.sectionCode,
        room: hit.room,
      });
    }
  }

  // 2. Exam clashes introduced by selecting candidate
  const hypothetical = [...effectiveSelections, candidate];
  const fullAnalysis = analyzeTimetable(hypothetical, catalogueByOfferingId);
  const examClashes: {
    examType: 'midsemester' | 'comprehensive';
    examDate: string;
    timeWindowLabel: string;
    withOfferingId: number;
    withCourseCode: string;
  }[] = [];

  for (const ec of fullAnalysis.examClashes) {
    const includesCandidateCourse = ec.items.some((i) => i.offeringId === candidate.offeringId);
    if (!includesCandidateCourse) continue;
    for (const other of ec.items) {
      if (other.offeringId === candidate.offeringId) continue;
      if (
        !examClashes.some(
          (x) =>
            x.examType === ec.examType &&
            x.examDate === ec.examDate &&
            x.withOfferingId === other.offeringId,
        )
      ) {
        examClashes.push({
          examType: ec.examType,
          examDate: ec.examDate,
          timeWindowLabel: ec.timeWindowLabel,
          withOfferingId: other.offeringId,
          withCourseCode: other.courseCode,
        });
      }
    }
  }

  return {
    willClash: classClashes.length > 0 || examClashes.length > 0,
    classClashes,
    examClashes,
  };
}

function formatClock12(totalMinutes: number): string {
  const hour24 = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${meridiem}`;
}

function examDateSortValue(examDate: string | null): number {
  if (!examDate) return Number.MAX_SAFE_INTEGER;
  const [dayStr, monthStr] = examDate.split('/');
  const day = Number.parseInt(dayStr ?? '', 10);
  const month = Number.parseInt(monthStr ?? '', 10);
  if (!Number.isFinite(day) || !Number.isFinite(month)) return Number.MAX_SAFE_INTEGER;
  return month * 100 + day;
}

function formatExamTimeLabel(slot: ExamSlot): string {
  if (slot.startMinute !== null && slot.endMinute !== null) {
    const range = `${formatClock12(slot.startMinute)} – ${formatClock12(slot.endMinute)}`;
    if (slot.slotLabel === 'FN' || slot.slotLabel === 'AN') {
      return `${slot.slotLabel} (${range})`;
    }
    return range;
  }
  return slot.slotLabel ?? slot.rawNotation;
}

export function buildExamScheduleSummary(
  selections: Pick<TimetableSelectionItem, 'offeringId' | 'sectionId'>[],
  catalogueByOfferingId: ReadonlyMap<number, CatalogueCourse>,
  existingAnalysis?: ClashAnalysis,
): ExamScheduleSummary {
  const analysis = existingAnalysis ?? analyzeTimetable(selections, catalogueByOfferingId);
  const clashOfferingsByType: Record<'midsemester' | 'comprehensive', Set<number>> = {
    midsemester: new Set<number>(),
    comprehensive: new Set<number>(),
  };
  for (const clash of analysis.examClashes) {
    for (const item of clash.items) {
      clashOfferingsByType[clash.examType].add(item.offeringId);
    }
  }

  const byCourse = new Map<number, { course: CatalogueCourse; sections: CatalogueSection[] }>();
  for (const sel of selections) {
    const course = catalogueByOfferingId.get(sel.offeringId);
    if (!course) continue;
    const section = course.sections.find((s) => s.id === sel.sectionId);
    if (!section) continue;
    let entry = byCourse.get(course.offeringId);
    if (!entry) {
      entry = { course, sections: [] };
      byCourse.set(course.offeringId, entry);
    }
    if (!entry.sections.some((s) => s.id === section.id)) {
      entry.sections.push(section);
    }
  }

  const midsemester: ExamScheduleEntry[] = [];
  const comprehensive: ExamScheduleEntry[] = [];
  let includedCourseCount = 0;

  for (const { course, sections } of byCourse.values()) {
    if (getCourseExamStatus(course) === 'no_exam') {
      continue;
    }
    includedCourseCount += 1;

    for (const examType of ['midsemester', 'comprehensive'] as const) {
      const target = examType === 'midsemester' ? midsemester : comprehensive;
      const resolved = resolveCourseExamSlots(course, sections, examType);
      const hasClash = clashOfferingsByType[examType].has(course.offeringId);

      if (resolved.slots.length > 0) {
        const seenKeys = new Set<string>();
        for (const slot of resolved.slots) {
          const key = `${slot.examDate ?? ''}|${slot.startMinute ?? ''}|${slot.endMinute ?? ''}|${slot.rawNotation}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);

          const isComplete =
            slot.parseOk &&
            slot.examDate !== null &&
            slot.startMinute !== null &&
            slot.endMinute !== null;

          target.push({
            offeringId: course.offeringId,
            courseCode: course.code,
            courseTitle: course.title,
            examType,
            sectionCode: slot.sectionCode,
            dateLabel: isComplete ? slot.examDate! : 'Unparsed',
            timeLabel: isComplete
              ? formatExamTimeLabel(slot)
              : resolved.missingReason ?? slot.rawNotation,
            examDate: slot.examDate,
            startMinute: slot.startMinute,
            endMinute: slot.endMinute,
            isComplete,
            hasClash,
          });
        }
      } else {
        target.push({
          offeringId: course.offeringId,
          courseCode: course.code,
          courseTitle: course.title,
          examType,
          sectionCode: null,
          dateLabel: resolved.missingReason?.startsWith('Select a lecture section')
            ? 'Pending section'
            : 'Missing',
          timeLabel: resolved.missingReason ?? 'Missing / not listed',
          examDate: null,
          startMinute: null,
          endMinute: null,
          isComplete: false,
          hasClash,
        });
      }
    }
  }

  const compareEntries = (a: ExamScheduleEntry, b: ExamScheduleEntry): number => {
    const dDiff = examDateSortValue(a.examDate) - examDateSortValue(b.examDate);
    if (dDiff !== 0) return dDiff;
    const sA = a.startMinute ?? Number.MAX_SAFE_INTEGER;
    const sB = b.startMinute ?? Number.MAX_SAFE_INTEGER;
    if (sA !== sB) return sA - sB;
    const eA = a.endMinute ?? Number.MAX_SAFE_INTEGER;
    const eB = b.endMinute ?? Number.MAX_SAFE_INTEGER;
    if (eA !== eB) return eA - eB;
    return a.courseCode.localeCompare(b.courseCode);
  };

  midsemester.sort(compareEntries);
  comprehensive.sort(compareEntries);

  return {
    includedCourseCount,
    midsemester,
    comprehensive,
  };
}

export interface SectionToggleResult {
  ok: boolean;
  errorCode?: 'MAX_COURSES_EXCEEDED' | 'REGISTERED_SECTION_LOCKED' | 'SECTION_NOT_FOUND';
  errorMessage?: string;
  nextSelections: { offeringId: number; sectionId: number }[];
  replacedSectionIds: number[];
  action: 'added' | 'replaced' | 'removed' | 'blocked';
}

/**
 * Toggles or replaces a section for a course while enforcing at most one section
 * per component type (lecture, tutorial, practical) per course in a draft.
 *
 * When `enforceRegistrationLock` is true, sections marked `isRegistered` cannot be
 * removed or replaced until explicitly unmarked.
 */
export function toggleSectionWithReplacement(params: {
  currentSelections: Pick<TimetableSelectionItem, 'offeringId' | 'sectionId' | 'isRegistered'>[];
  course: CatalogueCourse;
  sectionId: number;
  enforceRegistrationLock?: boolean;
  maxCourses?: number;
}): SectionToggleResult {
  const {
    currentSelections,
    course,
    sectionId,
    enforceRegistrationLock = true,
    maxCourses = MAX_TIMETABLE_COURSES,
  } = params;

  const currentPairs = currentSelections.map((s) => ({
    offeringId: s.offeringId,
    sectionId: s.sectionId,
  }));

  const targetSection = course.sections.find((s) => s.id === sectionId);
  if (!targetSection) {
    return {
      ok: false,
      errorCode: 'SECTION_NOT_FOUND',
      errorMessage: `Section ${sectionId} was not found for ${course.code}.`,
      nextSelections: currentPairs,
      replacedSectionIds: [],
      action: 'blocked',
    };
  }

  const existingExact = currentSelections.find((s) => s.sectionId === sectionId);
  if (existingExact) {
    if (enforceRegistrationLock && existingExact.isRegistered) {
      return {
        ok: false,
        errorCode: 'REGISTERED_SECTION_LOCKED',
        errorMessage: `${course.code} ${targetSection.sectionCode} is confirmed registered. Unmark its registration in Registration mode before removing it.`,
        nextSelections: currentPairs,
        replacedSectionIds: [],
        action: 'blocked',
      };
    }

    return {
      ok: true,
      nextSelections: currentPairs.filter((s) => s.sectionId !== sectionId),
      replacedSectionIds: [],
      action: 'removed',
    };
  }

  const sectionById = new Map(course.sections.map((s) => [s.id, s]));
  const sameComponentSelections = currentSelections.filter(
    (s) =>
      s.offeringId === course.offeringId &&
      sectionById.get(s.sectionId)?.component === targetSection.component,
  );

  if (enforceRegistrationLock) {
    const lockedSameComp = sameComponentSelections.filter((s) => s.isRegistered);
    if (lockedSameComp.length > 0) {
      const lockedCodes = lockedSameComp
        .map((s) => sectionById.get(s.sectionId)?.sectionCode ?? String(s.sectionId))
        .join(', ');
      return {
        ok: false,
        errorCode: 'REGISTERED_SECTION_LOCKED',
        errorMessage: `Confirmed registered section ${course.code} ${lockedCodes} cannot be replaced. Unmark its registration in Registration mode first.`,
        nextSelections: currentPairs,
        replacedSectionIds: [],
        action: 'blocked',
      };
    }
  }

  const distinctOfferings = new Set(currentSelections.map((s) => s.offeringId));
  if (!distinctOfferings.has(course.offeringId) && distinctOfferings.size >= maxCourses) {
    return {
      ok: false,
      errorCode: 'MAX_COURSES_EXCEEDED',
      errorMessage: `Maximum of ${maxCourses} distinct courses reached. Remove a course or add "${course.code}" to Extra Courses instead.`,
      nextSelections: currentPairs,
      replacedSectionIds: [],
      action: 'blocked',
    };
  }

  const replacedIds = sameComponentSelections.map((s) => s.sectionId);
  const replacedSet = new Set(replacedIds);
  const nextSelections = [
    ...currentPairs.filter((s) => !replacedSet.has(s.sectionId)),
    { offeringId: course.offeringId, sectionId },
  ];

  return {
    ok: true,
    nextSelections,
    replacedSectionIds: replacedIds,
    action: replacedIds.length > 0 ? 'replaced' : 'added',
  };
}
