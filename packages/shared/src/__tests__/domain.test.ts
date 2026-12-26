import { describe, expect, it } from 'vitest';
import {
  analyzeTimetable,
  buildExamScheduleSummary,
  evaluateCourseExamStatus,
  isNoExamCourse,
  parseBitsHyderabadStudentEmail,
  parseExamNotation,
  previewSectionClash,
  suggestCourseReplacements,
  suggestRegistrationAdjustments,
  toggleSectionWithReplacement,
  type CatalogueCourse,
  type TimetableSelectionItem,
} from '../index.js';

describe('BITS Hyderabad student email validation', () => {
  it('derives batch and username for valid student emails', () => {
    const res = parseBitsHyderabadStudentEmail('F20250047@Hyderabad.Bits-Pilani.Ac.In ');
    expect(res).toEqual({
      valid: true,
      normalizedEmail: 'f20250047@hyderabad.bits-pilani.ac.in',
      admissionBatch: 2025,
      username: '5-0047',
      studentNumber: '0047',
    });

    const older = parseBitsHyderabadStudentEmail('f20231209@hyderabad.bits-pilani.ac.in');
    expect(older.valid).toBe(true);
    if (older.valid) {
      expect(older.username).toBe('3-1209');
      expect(older.admissionBatch).toBe(2023);
    }
  });

  it('rejects non-Hyderabad, non-student, and malformed emails', () => {
    expect(parseBitsHyderabadStudentEmail('user@gmail.com').valid).toBe(false);
    expect(parseBitsHyderabadStudentEmail('f20250047@pilani.bits-pilani.ac.in').valid).toBe(false);
    expect(parseBitsHyderabadStudentEmail('prof.sharma@hyderabad.bits-pilani.ac.in').valid).toBe(
      false,
    );
    expect(parseBitsHyderabadStudentEmail('h20250012@hyderabad.bits-pilani.ac.in').valid).toBe(
      false,
    );
    expect(parseBitsHyderabadStudentEmail('f2025004@hyderabad.bits-pilani.ac.in').valid).toBe(
      false,
    );
  });
});

describe('Exam notation parser', () => {
  it('parses midsemester ranges including noon-crossing and PDF typos', () => {
    const morning = parseExamNotation('midsemester', '09/10 - 9.30 - 11.00AM');
    expect(morning).toMatchObject({
      examDate: '09/10',
      startMinute: 9 * 60 + 30,
      endMinute: 11 * 60,
      parseOk: true,
    });

    const noonCross = parseExamNotation('midsemester', '05/10 - 11.30 - 1.00PM0');
    expect(noonCross).toMatchObject({
      examDate: '05/10',
      startMinute: 11 * 60 + 30,
      endMinute: 13 * 60,
      parseOk: true,
    });

    const afternoon = parseExamNotation('midsemester', '07/10 - 4.00 - 5.30PM');
    expect(afternoon).toMatchObject({
      examDate: '07/10',
      startMinute: 16 * 60,
      endMinute: 17 * 60 + 30,
      parseOk: true,
    });

    const singleDigitDay = parseExamNotation('midsemester', '8/03 - 4.00 - 5.30PM');
    expect(singleDigitDay).toMatchObject({
      examDate: '08/03',
      startMinute: 16 * 60,
      endMinute: 17 * 60 + 30,
      parseOk: true,
    });

    const compactHourEnd = parseExamNotation('midsemester', '08/03 - 09:30-11AM');
    expect(compactHourEnd).toMatchObject({
      examDate: '08/03',
      startMinute: 9 * 60 + 30,
      endMinute: 11 * 60,
      parseOk: true,
    });
  });

  it('parses comprehensive FN and AN slots', () => {
    expect(parseExamNotation('comprehensive', '08/12 FN')).toMatchObject({
      examDate: '08/12',
      slotLabel: 'FN',
      startMinute: 540,
      endMinute: 720,
      parseOk: true,
    });
    expect(parseExamNotation('comprehensive', '11/12 AN')).toMatchObject({
      examDate: '11/12',
      slotLabel: 'AN',
      startMinute: 840,
      endMinute: 1020,
      parseOk: true,
    });
  });
});

function makeFixtureCatalogue(): Map<number, CatalogueCourse> {
  const c1: CatalogueCourse = {
    offeringId: 1,
    courseId: 1,
    code: 'CS F212',
    title: 'Data Base Systems',
    computerCode: '1095',
    lectureHours: 3,
    practicalHours: 1,
    units: 4,
    examInfoComplete: true,
    sections: [
      {
        id: 101,
        offeringId: 1,
        sectionCode: 'L1',
        component: 'lecture',
        instructors: ['Manik Gupta'],
        meetings: [
          { day: 'mon', period: 3, room: 'F106' },
          { day: 'wed', period: 3, room: 'F106' },
        ],
      },
      {
        id: 102,
        offeringId: 1,
        sectionCode: 'P1',
        component: 'practical',
        instructors: ['Manik Gupta'],
        meetings: [{ day: 'tue', period: 6, room: 'D312' }],
      },
      {
        id: 103,
        offeringId: 1,
        sectionCode: 'P2',
        component: 'practical',
        instructors: ['Prajna Devi'],
        meetings: [{ day: 'thu', period: 6, room: 'D312' }],
      },
    ],
    exams: [
      {
        id: 1,
        offeringId: 1,
        examType: 'midsemester',
        sectionCode: 'L1',
        rawNotation: '07/10 - 4.00 - 5.30PM',
        examDate: '07/10',
        startMinute: 960,
        endMinute: 1050,
        slotLabel: '16:00-17:30',
        parseOk: true,
      },
      {
        id: 2,
        offeringId: 1,
        examType: 'comprehensive',
        sectionCode: 'L1',
        rawNotation: '08/12 FN',
        examDate: '08/12',
        startMinute: 540,
        endMinute: 720,
        slotLabel: 'FN',
        parseOk: true,
      },
    ],
  };

  const c2: CatalogueCourse = {
    offeringId: 2,
    courseId: 2,
    code: 'MATH F211',
    title: 'Mathematics III',
    computerCode: '1022',
    lectureHours: 3,
    practicalHours: 0,
    units: 3,
    examInfoComplete: true,
    sections: [
      {
        id: 201,
        offeringId: 2,
        sectionCode: 'L1',
        component: 'lecture',
        instructors: ['Prof A'],
        meetings: [{ day: 'mon', period: 9, room: 'F104' }],
      },
      {
        id: 202,
        offeringId: 2,
        sectionCode: 'T1',
        component: 'tutorial',
        instructors: ['Prof A'],
        meetings: [{ day: 'tue', period: 6, room: 'G107' }], // clashes with CS F212 P1!
      },
      {
        id: 203,
        offeringId: 2,
        sectionCode: 'T2',
        component: 'tutorial',
        instructors: ['Prof B'],
        meetings: [{ day: 'fri', period: 4, room: 'G107' }], // clash-free!
      },
    ],
    exams: [
      {
        id: 3,
        offeringId: 2,
        examType: 'midsemester',
        sectionCode: 'L1',
        rawNotation: '08/10 - 9.30 - 11.00AM',
        examDate: '08/10',
        startMinute: 570,
        endMinute: 660,
        slotLabel: '09:30-11:00',
        parseOk: true,
      },
      {
        id: 4,
        offeringId: 2,
        examType: 'comprehensive',
        sectionCode: 'L1',
        rawNotation: '09/12 AN',
        examDate: '09/12',
        startMinute: 840,
        endMinute: 1020,
        slotLabel: 'AN',
        parseOk: true,
      },
    ],
  };

  const c3: CatalogueCourse = {
    offeringId: 3,
    courseId: 3,
    code: 'BITS F240',
    title: 'Sample Incomplete Exam Course',
    computerCode: '9999',
    lectureHours: 3,
    practicalHours: 0,
    units: 3,
    examInfoComplete: false,
    sections: [
      {
        id: 301,
        offeringId: 3,
        sectionCode: 'L1',
        component: 'lecture',
        instructors: ['Prof X'],
        meetings: [{ day: 'sat', period: 2, room: 'G101' }],
      },
      {
        id: 302,
        offeringId: 3,
        sectionCode: 'L2',
        component: 'lecture',
        instructors: ['Prof Y'],
        meetings: [{ day: 'sat', period: 4, room: 'G102' }],
      },
    ],
    exams: [
      // Only L2 has midsem, neither has comprehensive
      {
        id: 5,
        offeringId: 3,
        examType: 'midsemester',
        sectionCode: 'L2',
        rawNotation: '07/10 - 4.00 - 5.30PM', // clashes with CS F212 midsem!
        examDate: '07/10',
        startMinute: 960,
        endMinute: 1050,
        slotLabel: '16:00-17:30',
        parseOk: true,
      },
    ],
  };

  return new Map([
    [1, c1],
    [2, c2],
    [3, c3],
  ]);
}

describe('Clash analysis & incomplete exam warnings', () => {
  it('detects class clashes, exam clashes, and incomplete exam info', () => {
    const map = makeFixtureCatalogue();
    const res = analyzeTimetable(
      [
        { offeringId: 1, sectionId: 101 },
        { offeringId: 1, sectionId: 102 }, // Tue P6
        { offeringId: 2, sectionId: 202 }, // Tue P6 -> class clash!
        { offeringId: 3, sectionId: 302 }, // L2 -> midsem clash with CS F212 + missing compre!
      ],
      map,
    );

    expect(res.classClashes).toHaveLength(1);
    expect(res.classClashes[0]).toMatchObject({ day: 'tue', period: 6 });

    expect(res.examClashes).toHaveLength(1);
    expect(res.examClashes[0]).toMatchObject({ examType: 'midsemester', examDate: '07/10' });

    expect(res.incompleteExamWarnings).toHaveLength(1);
    expect(res.incompleteExamWarnings[0]).toMatchObject({
      courseCode: 'BITS F240',
      missingMidsem: false,
      missingComprehensive: true,
    });
  });

  it('warns when selected lecture section lacks its own exam entry (L1 vs L2)', () => {
    const map = makeFixtureCatalogue();
    const res = analyzeTimetable([{ offeringId: 3, sectionId: 301 }], map);
    expect(res.incompleteExamWarnings[0].missingMidsem).toBe(true);
    expect(res.incompleteExamWarnings[0].missingComprehensive).toBe(true);
  });

  it('distinguishes genuine no-exam courses (projects/labs) from genuinely incomplete exam courses', () => {
    const studyProject: CatalogueCourse = {
      offeringId: 401,
      courseId: 401,
      code: 'CS F266',
      title: 'STUDY PROJECT',
      computerCode: '1100',
      lectureHours: 0,
      practicalHours: 0,
      units: 3,
      examInfoComplete: false,
      sections: [],
      exams: [],
    };
    const labProject: CatalogueCourse = {
      offeringId: 402,
      courseId: 402,
      code: 'CS F366',
      title: 'LABORATORY PROJECT',
      computerCode: '1101',
      lectureHours: 0,
      practicalHours: 0,
      units: 3,
      examInfoComplete: false,
      sections: [],
      exams: [],
    };
    const pureLab: CatalogueCourse = {
      offeringId: 403,
      courseId: 403,
      code: 'EEE F245',
      title: 'CONTROL SYSTEMS LABORATORY',
      computerCode: '1889',
      lectureHours: 0,
      practicalHours: 1,
      units: 1,
      examInfoComplete: false,
      sections: [
        {
          id: 4031,
          offeringId: 403,
          sectionCode: 'P1',
          component: 'practical',
          instructors: ['Prof Lab'],
          meetings: [{ day: 'wed', period: 6, room: 'K125' }],
        },
      ],
      exams: [],
    };
    const missingLectureExam: CatalogueCourse = {
      offeringId: 404,
      courseId: 404,
      code: 'HSS F101',
      title: 'UNDERSTANDING SELF AND SOCIETY',
      computerCode: '2001',
      lectureHours: 2,
      practicalHours: 0,
      units: 2,
      examInfoComplete: false,
      sections: [
        {
          id: 4041,
          offeringId: 404,
          sectionCode: 'L1',
          component: 'lecture',
          instructors: ['Prof HSS'],
          meetings: [{ day: 'mon', period: 4, room: 'F101' }],
        },
      ],
      exams: [],
    };

    expect(isNoExamCourse(studyProject)).toBe(true);
    expect(evaluateCourseExamStatus(studyProject)).toBe('no_exam');
    expect(evaluateCourseExamStatus(labProject)).toBe('no_exam');
    expect(evaluateCourseExamStatus(pureLab)).toBe('no_exam');
    expect(evaluateCourseExamStatus(missingLectureExam)).toBe('incomplete');

    const map = new Map<number, CatalogueCourse>([
      [pureLab.offeringId, pureLab],
      [missingLectureExam.offeringId, missingLectureExam],
    ]);
    const analysis = analyzeTimetable(
      [
        { offeringId: pureLab.offeringId, sectionId: 4031 },
        { offeringId: missingLectureExam.offeringId, sectionId: 4041 },
      ],
      map,
    );
    expect(analysis.incompleteExamWarnings).toHaveLength(1);
    expect(analysis.incompleteExamWarnings[0].courseCode).toBe('HSS F101');
  });

  it('previews class and exam clashes before a section is added', () => {
    const map = makeFixtureCatalogue();
    const current = [
      { offeringId: 1, sectionId: 101 },
      { offeringId: 1, sectionId: 102 }, // Tue P6, midsem 07/10 16:00-17:30
    ];

    // MATH F211 T1 (202) is Tue P6 -> predicts class clash before adding!
    const t1Preview = previewSectionClash(current, { offeringId: 2, sectionId: 202 }, map);
    expect(t1Preview.willClash).toBe(true);
    expect(t1Preview.classClashes).toHaveLength(1);
    expect(t1Preview.classClashes[0]).toMatchObject({
      day: 'tue',
      period: 6,
      withCourseCode: 'CS F212',
      withSectionCode: 'P1',
    });

    // MATH F211 T2 (203) is Fri P4 -> clash-free!
    const t2Preview = previewSectionClash(current, { offeringId: 2, sectionId: 203 }, map);
    expect(t2Preview.willClash).toBe(false);

    // BITS F240 L2 (302) has midsem 07/10 16:00-17:30 -> predicts exam clash before adding!
    const examPreview = previewSectionClash(current, { offeringId: 3, sectionId: 302 }, map);
    expect(examPreview.willClash).toBe(true);
    expect(examPreview.examClashes[0]).toMatchObject({
      examType: 'midsemester',
      withCourseCode: 'CS F212',
    });
  });

  it('flags courses missing required components (e.g. lecture added without practical/tutorial)', () => {
    const map = makeFixtureCatalogue();
    const res = analyzeTimetable([{ offeringId: 1, sectionId: 101 }], map); // CS F212 has L + P, only L1 selected
    expect(res.missingComponentWarnings).toHaveLength(1);
    expect(res.missingComponentWarnings[0]).toEqual({
      offeringId: 1,
      courseCode: 'CS F212',
      missingComponents: ['practical'],
    });
  });

  it('suggests course replacements from extras and friends’ courses while preserving registered sections', () => {
    const map = makeFixtureCatalogue();
    const current: TimetableSelectionItem[] = [
      { offeringId: 1, sectionId: 101, isRegistered: true }, // CS F212 L1 registered
      { offeringId: 1, sectionId: 102, isRegistered: true }, // CS F212 P1 registered
      { offeringId: 3, sectionId: 301, isRegistered: false }, // BITS F240 unavailable!
    ];

    // MATH F211 (offeringId 2) is in extras & has friend presence on T2 (203), while T1 (202) clashes with CS F212 P1
    const res = suggestCourseReplacements({
      currentSelections: current,
      unavailableOfferingId: 3,
      extraOfferingIds: [2],
      friendPresenceByOffering: { 2: { friendsCount: 2, mutualsCount: 1, hints: ['Aarav', '4-920'] } },
      friendPresenceBySection: { 203: { friendsCount: 2, mutualsCount: 1, hints: ['Aarav', '4-920'] } },
      catalogueByOfferingId: map,
    });

    expect(res.canPreserveAllRegistered).toBe(true);
    expect(res.plans.length).toBeGreaterThan(0);
    expect(res.plans[0]).toMatchObject({
      replacementCourseCode: 'MATH F211',
      source: 'both',
      extraPosition: 1,
      courseFriendsCount: 2,
      courseMutualsCount: 1,
    });
    // Must pick T2 (203) instead of clashing T1 (202)
    expect(res.plans[0].chosenSections.map((s) => s.sectionCode)).toEqual(['L1', 'T2']);
  });
});

describe('Registration adjustment solver', () => {
  it('preserves registered sections and suggests minimal clash-free swaps', () => {
    const map = makeFixtureCatalogue();
    const current: TimetableSelectionItem[] = [
      { offeringId: 1, sectionId: 101, isRegistered: true }, // CS F212 L1 registered
      { offeringId: 1, sectionId: 102, isRegistered: true }, // CS F212 P1 registered (Tue P6)
      { offeringId: 2, sectionId: 201, isRegistered: false }, // MATH F211 L1 planned
      { offeringId: 2, sectionId: 202, isRegistered: false }, // MATH F211 T1 planned -> imagine T1 is full/clashing!
    ];

    const res = suggestRegistrationAdjustments({
      currentSelections: current,
      unavailableSectionIds: [202],
      catalogueByOfferingId: map,
    });

    expect(res.canPreserveAllRegistered).toBe(true);
    expect(res.plans.length).toBeGreaterThan(0);
    expect(res.plans[0].totalChanges).toBe(1);
    expect(res.plans[0].preservedRegisteredCount).toBe(2);
    expect(res.plans[0].changes[0]).toMatchObject({
      courseCode: 'MATH F211',
      fromSectionCode: 'T1',
      toSectionCode: 'T2',
    });
  });

  it('blocks automatic replacement if unavailable section is already marked registered', () => {
    const map = makeFixtureCatalogue();
    const current: TimetableSelectionItem[] = [
      { offeringId: 1, sectionId: 102, isRegistered: true },
    ];
    const res = suggestRegistrationAdjustments({
      currentSelections: current,
      unavailableSectionIds: [102],
      catalogueByOfferingId: map,
    });
    expect(res.canPreserveAllRegistered).toBe(false);
    expect(res.plans).toHaveLength(0);
  });
});

describe('Exam schedule summary builder', () => {
  it('separates midsem and compre, sorts chronologically by date & time, excludes no-exam courses, and flags clashes', () => {
    const map = makeFixtureCatalogue();
    const earlierSameDay: CatalogueCourse = {
      offeringId: 4,
      courseId: 4,
      code: 'ECON F211',
      title: 'Principles of Economics',
      computerCode: '1100',
      lectureHours: 3,
      practicalHours: 0,
      units: 3,
      examInfoComplete: true,
      sections: [
        {
          id: 401,
          offeringId: 4,
          sectionCode: 'L1',
          component: 'lecture',
          instructors: ['Prof E'],
          meetings: [{ day: 'tue', period: 2, room: 'F102' }],
        },
      ],
      exams: [
        {
          id: 6,
          offeringId: 4,
          examType: 'midsemester',
          sectionCode: 'L1',
          rawNotation: '07/10 - 9.30 - 11.00AM',
          examDate: '07/10',
          startMinute: 570,
          endMinute: 660,
          slotLabel: '09:30-11:00',
          parseOk: true,
        },
        {
          id: 7,
          offeringId: 4,
          examType: 'comprehensive',
          sectionCode: 'L1',
          rawNotation: '09/12 FN',
          examDate: '09/12',
          startMinute: 540,
          endMinute: 720,
          slotLabel: 'FN',
          parseOk: true,
        },
      ],
    };
    const noExamCourse: CatalogueCourse = {
      offeringId: 5,
      courseId: 5,
      code: 'CS F266',
      title: 'Study Project',
      computerCode: '1199',
      lectureHours: 0,
      practicalHours: 0,
      units: 3,
      examInfoComplete: true,
      examStatus: 'no_exam',
      sections: [
        {
          id: 501,
          offeringId: 5,
          sectionCode: 'P1',
          component: 'practical',
          instructors: ['Prof P'],
          meetings: [],
        },
      ],
      exams: [],
    };
    map.set(4, earlierSameDay);
    map.set(5, noExamCourse);

    const selections: TimetableSelectionItem[] = [
      { offeringId: 2, sectionId: 201, isRegistered: false }, // MATH F211: 08/10 9:30AM, 09/12 AN
      { offeringId: 1, sectionId: 101, isRegistered: false }, // CS F212: 07/10 4:00PM (clashes midsem w/ BITS F240 L2), 08/12 FN
      { offeringId: 4, sectionId: 401, isRegistered: false }, // ECON F211: 07/10 9:30AM, 09/12 FN
      { offeringId: 3, sectionId: 302, isRegistered: false }, // BITS F240 L2: 07/10 4:00PM, missing compre
      { offeringId: 5, sectionId: 501, isRegistered: false }, // CS F266 no_exam -> excluded
    ];

    const analysis = analyzeTimetable(selections, map);
    expect(analysis.examClashes).toHaveLength(1);

    const summary = buildExamScheduleSummary(selections, map, analysis);
    expect(summary.includedCourseCount).toBe(4);

    // Mid-semester chronological order: 07/10 9:30 AM (ECON F211), 07/10 4:00 PM (BITS F240, CS F212), 08/10 9:30 AM (MATH F211)
    expect(summary.midsemester.map((e) => e.courseCode)).toEqual([
      'ECON F211',
      'BITS F240',
      'CS F212',
      'MATH F211',
    ]);
    expect(summary.midsemester[0]).toMatchObject({
      courseTitle: 'Principles of Economics',
      dateLabel: '07/10',
      timeLabel: '9:30 AM – 11:00 AM',
      hasClash: false,
      isComplete: true,
    });
    expect(summary.midsemester[1].hasClash).toBe(true);
    expect(summary.midsemester[2].hasClash).toBe(true);

    // Comprehensive chronological order: 08/12 FN (CS F212), 09/12 FN (ECON F211), 09/12 AN (MATH F211), Missing (BITS F240)
    expect(summary.comprehensive.map((e) => e.courseCode)).toEqual([
      'CS F212',
      'ECON F211',
      'MATH F211',
      'BITS F240',
    ]);
    expect(summary.comprehensive[0]).toMatchObject({
      dateLabel: '08/12',
      timeLabel: 'FN (9:00 AM – 12:00 PM)',
      isComplete: true,
    });
    expect(summary.comprehensive[2]).toMatchObject({
      dateLabel: '09/12',
      timeLabel: 'AN (2:00 PM – 5:00 PM)',
      isComplete: true,
    });
    expect(summary.comprehensive[3]).toMatchObject({
      courseCode: 'BITS F240',
      isComplete: false,
    });
  });
});

describe('Single-section-per-component enforcement and replacement', () => {
  it('replaces existing section of the same component, keeps other components independent, and recalculates clashes', () => {
    const map = makeFixtureCatalogue();
    const cs212 = map.get(1)!;
    const math211 = map.get(2)!;

    // Select CS F212 L1 (101) + P1 (102 Tue P6), plus MATH F211 L1 (201) + T1 (202 Tue P6 -> clashes with CS F212 P1!)
    let selections: TimetableSelectionItem[] = [
      { offeringId: 1, sectionId: 101, isRegistered: false },
      { offeringId: 1, sectionId: 102, isRegistered: false },
      { offeringId: 2, sectionId: 201, isRegistered: false },
      { offeringId: 2, sectionId: 202, isRegistered: false },
    ];
    expect(analyzeTimetable(selections, map).classClashes).toHaveLength(1);

    // Replace CS F212 P1 (102) with P2 (103 Thu P6): P1 replaced, L1 kept, clash cleared!
    const swapPractical = toggleSectionWithReplacement({
      currentSelections: selections,
      course: cs212,
      sectionId: 103,
    });
    expect(swapPractical.ok).toBe(true);
    expect(swapPractical.action).toBe('replaced');
    expect(swapPractical.replacedSectionIds).toEqual([102]);
    expect(swapPractical.nextSelections).toEqual([
      { offeringId: 1, sectionId: 101 },
      { offeringId: 2, sectionId: 201 },
      { offeringId: 2, sectionId: 202 },
      { offeringId: 1, sectionId: 103 },
    ]);
    expect(analyzeTimetable(swapPractical.nextSelections, map).classClashes).toHaveLength(0);

    // Same-component clash preview ignores the section being replaced (CS F212 P2 vs P1),
    // but still warns if replacement clashes with another course/component (MATH F211 T2 vs T1 stays clash-free)
    const previewP2 = previewSectionClash(selections, { offeringId: 1, sectionId: 103 }, map);
    expect(previewP2.willClash).toBe(false);

    // Add a second lecture L2 to CS F212 overlapping L1 at Mon P3: previewing L2 should NOT clash with L1 since L2 replaces L1
    const cs212WithL2: CatalogueCourse = {
      ...cs212,
      sections: [
        ...cs212.sections,
        {
          id: 104,
          offeringId: 1,
          sectionCode: 'L2',
          component: 'lecture',
          instructors: ['Prof L2'],
          meetings: [{ day: 'mon', period: 3, room: 'F107' }],
        },
      ],
    };
    const mapWithL2 = new Map(map);
    mapWithL2.set(1, cs212WithL2);
    const previewL2 = previewSectionClash(selections, { offeringId: 1, sectionId: 104 }, mapWithL2);
    expect(previewL2.willClash).toBe(false);

    // Replacing MATH F211 T1 (202) with T2 (203) works even when timetable is at MAX_TIMETABLE_COURSES (8 distinct courses)
    selections = [
      ...selections,
      { offeringId: 3, sectionId: 301, isRegistered: false },
      { offeringId: 4, sectionId: 401, isRegistered: false },
      { offeringId: 5, sectionId: 501, isRegistered: false },
      { offeringId: 6, sectionId: 601, isRegistered: false },
      { offeringId: 7, sectionId: 701, isRegistered: false },
      { offeringId: 8, sectionId: 801, isRegistered: false },
    ];
    const swapAtMax = toggleSectionWithReplacement({
      currentSelections: selections,
      course: math211,
      sectionId: 203,
      maxCourses: 8,
    });
    expect(swapAtMax.ok).toBe(true);
    expect(swapAtMax.action).toBe('replaced');
    expect(swapAtMax.replacedSectionIds).toEqual([202]);
  });

  it('prevents replacing or removing confirmed registered sections while allowing unregistered components', () => {
    const map = makeFixtureCatalogue();
    const cs212 = map.get(1)!;
    const cs212WithL2: CatalogueCourse = {
      ...cs212,
      sections: [
        ...cs212.sections,
        {
          id: 104,
          offeringId: 1,
          sectionCode: 'L2',
          component: 'lecture',
          instructors: ['Prof L2'],
          meetings: [{ day: 'fri', period: 2, room: 'F107' }],
        },
      ],
    };

    const current: TimetableSelectionItem[] = [
      { offeringId: 1, sectionId: 101, isRegistered: true }, // L1 confirmed registered
      { offeringId: 1, sectionId: 102, isRegistered: false }, // P1 planned
    ];

    // Trying to replace confirmed L1 with L2 is blocked
    const replaceLocked = toggleSectionWithReplacement({
      currentSelections: current,
      course: cs212WithL2,
      sectionId: 104,
      enforceRegistrationLock: true,
    });
    expect(replaceLocked.ok).toBe(false);
    expect(replaceLocked.errorCode).toBe('REGISTERED_SECTION_LOCKED');

    // Trying to uncheck confirmed L1 is blocked
    const removeLocked = toggleSectionWithReplacement({
      currentSelections: current,
      course: cs212WithL2,
      sectionId: 101,
      enforceRegistrationLock: true,
    });
    expect(removeLocked.ok).toBe(false);
    expect(removeLocked.errorCode).toBe('REGISTERED_SECTION_LOCKED');

    // Replacing unregistered P1 with P2 succeeds while keeping confirmed L1 intact
    const swapUnregistered = toggleSectionWithReplacement({
      currentSelections: current,
      course: cs212WithL2,
      sectionId: 103,
      enforceRegistrationLock: true,
    });
    expect(swapUnregistered.ok).toBe(true);
    expect(swapUnregistered.action).toBe('replaced');
    expect(swapUnregistered.nextSelections).toEqual([
      { offeringId: 1, sectionId: 101 },
      { offeringId: 1, sectionId: 103 },
    ]);
  });
});
