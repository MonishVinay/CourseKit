export type DayCode = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export const DAYS: readonly DayCode[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export const DAY_LABELS: Record<DayCode, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
};

export const DAY_SHORT_LABELS: Record<DayCode, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
};

export type ComponentType = 'lecture' | 'tutorial' | 'practical';
export type CourseExamStatus = 'complete' | 'no_exam' | 'incomplete';
export type DegreeType = 'single' | 'dual' | 'awaiting_dual';
export type TimetableVisibility = 'followers' | 'mutuals' | 'nobody';
export type RelationshipState = 'none' | 'following' | 'followed_by' | 'mutual';

export const SEMESTER_LABELS = [
  '1-1',
  '1-2',
  '2-1',
  '2-2',
  '3-1',
  '3-2',
  '4-1',
  '4-2',
  '5-1',
  '5-2',
] as const;

export type SemesterLabel = (typeof SEMESTER_LABELS)[number];

export const MAX_TIMETABLE_COURSES = 8;

export interface PeriodDef {
  number: number;
  start: string;
  end: string;
}

export interface AcademicDateDef {
  label: string;
  date: string;
  end?: string;
}

export interface SectionMeeting {
  day: DayCode;
  period: number;
  room: string;
  sourcePage?: number | null;
}

export interface CatalogueSection {
  id: number;
  offeringId: number;
  sectionCode: string;
  component: ComponentType;
  instructors: string[];
  meetings: SectionMeeting[];
}

export interface ExamSlot {
  id: number;
  offeringId: number;
  examType: 'midsemester' | 'comprehensive';
  sectionCode: string | null;
  rawNotation: string;
  examDate: string | null;
  startMinute: number | null;
  endMinute: number | null;
  slotLabel: string | null;
  parseOk: boolean;
}

export interface CatalogueCourse {
  offeringId: number;
  courseId: number;
  code: string;
  title: string;
  computerCode: string | null;
  lectureHours: number;
  practicalHours: number;
  tutorialHours?: number;
  selfStudyHours?: number;
  creditHours?: number;
  units: number;
  examInfoComplete: boolean;
  examStatus?: CourseExamStatus;
  sections: CatalogueSection[];
  exams: ExamSlot[];
}

export interface SemesterInfo {
  id: number;
  code: string;
  academicYear: string;
  semesterNumber: number;
  campus: string;
  timezone: string;
  periods: PeriodDef[];
  dates: AcademicDateDef[];
}

export interface CatalogueResponse {
  semester: SemesterInfo;
  courses: CatalogueCourse[];
}

export interface ProgrammeInfo {
  code: string;
  name: string;
  category: string;
  degreeKind: 'single' | 'dual';
  mscCode: string | null;
  beCode: string | null;
  isVerified: boolean;
  notes: string | null;
}

export interface MandatoryRequirementOption {
  courseCode: string;
  offeringId: number | null;
  courseTitle: string | null;
  offeredInActiveSemester: boolean;
}

export interface MandatoryRequirement {
  id: number;
  programmeCode: string;
  semesterLabel: string;
  requirementType: 'mandatory' | 'alternative';
  rawSpec: string;
  isVerified: boolean;
  curriculumVersionName: string;
  curriculumAdmissionBatch: number | null;
  options: MandatoryRequirementOption[];
}

export interface TimetableSelectionItem {
  offeringId: number;
  sectionId: number;
  isRegistered: boolean;
  registeredAt?: string | null;
}

export interface ExtraCourseItem {
  offeringId: number;
  position: number;
  note?: string | null;
}

export interface TimetableSummary {
  id: string;
  studentId: string;
  semesterId: number;
  name: string;
  isMain: boolean;
  isRegistrationCopy: boolean;
  sourceDraftId: string | null;
  version: number;
  courseCount: number;
  sectionCount: number;
  registeredSectionCount: number;
  extraCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TimetableDetail extends TimetableSummary {
  selections: TimetableSelectionItem[];
  extras: ExtraCourseItem[];
}

export interface ClassClashItem {
  offeringId: number;
  courseCode: string;
  sectionId: number;
  sectionCode: string;
  component: ComponentType;
  room: string;
}

export interface ClassClash {
  day: DayCode;
  period: number;
  items: ClassClashItem[];
}

export interface ExamClashItem {
  offeringId: number;
  courseCode: string;
  sectionCode: string | null;
  rawNotation: string;
}

export interface ExamClash {
  examType: 'midsemester' | 'comprehensive';
  examDate: string;
  timeWindowLabel: string;
  items: ExamClashItem[];
}

export interface IncompleteExamWarning {
  offeringId: number;
  courseCode: string;
  missingMidsem: boolean;
  missingComprehensive: boolean;
  reasons: string[];
}

export interface MissingComponentWarning {
  offeringId: number;
  courseCode: string;
  missingComponents: ComponentType[];
}

export interface ClashAnalysis {
  distinctCourseCount: number;
  totalUnits: number;
  classClashes: ClassClash[];
  examClashes: ExamClash[];
  incompleteExamWarnings: IncompleteExamWarning[];
  missingComponentWarnings: MissingComponentWarning[];
  hasClashes: boolean;
}

export interface SectionPreviewClassClash {
  day: DayCode;
  period: number;
  withOfferingId: number;
  withCourseCode: string;
  withSectionId: number;
  withSectionCode: string;
  room: string;
}

export interface SectionPreviewExamClash {
  examType: 'midsemester' | 'comprehensive';
  examDate: string;
  timeWindowLabel: string;
  withOfferingId: number;
  withCourseCode: string;
}

export interface SectionClashPreview {
  willClash: boolean;
  classClashes: SectionPreviewClassClash[];
  examClashes: SectionPreviewExamClash[];
}

export interface AdjustmentChange {
  offeringId: number;
  courseCode: string;
  component: ComponentType;
  fromSectionId: number;
  fromSectionCode: string;
  toSectionId: number | null;
  toSectionCode: string | null;
}

export interface AdjustmentPlan {
  id: string;
  changes: AdjustmentChange[];
  totalChanges: number;
  preservedRegisteredCount: number;
  resultingSelections: TimetableSelectionItem[];
  disclaimer: string;
}

export interface AdjustmentSuggestionResult {
  canPreserveAllRegistered: boolean;
  hasAnyRegistered: boolean;
  plans: AdjustmentPlan[];
  message: string;
}

export interface CourseReplacementSectionInfo {
  sectionId: number;
  sectionCode: string;
  component: ComponentType;
  friendsCount: number;
  mutualsCount: number;
}

export interface CourseReplacementPlan {
  id: string;
  unavailableOfferingId: number;
  unavailableCourseCode: string;
  replacementOfferingId: number;
  replacementCourseCode: string;
  replacementCourseTitle: string;
  units: number;
  source: 'extra' | 'friends' | 'both';
  extraPosition: number | null;
  courseFriendsCount: number;
  courseMutualsCount: number;
  chosenSections: CourseReplacementSectionInfo[];
  resultingSelections: TimetableSelectionItem[];
  disclaimer: string;
}

export interface CourseReplacementResult {
  canPreserveAllRegistered: boolean;
  plans: CourseReplacementPlan[];
  message: string;
}

export interface StudentPrivateProfile {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  admissionBatch: number;
  degreeType: DegreeType | null;
  primaryBranchCode: string | null;
  secondaryBranchCode: string | null;
  effectiveProgrammeCode: string | null;
  currentSemester: string | null;
  onboardingCompleted: boolean;
  timetableVisibility: TimetableVisibility;
  shareDrafts: boolean;
}

export interface FriendPresenceCount {
  friendsCount: number;
  mutualsCount: number;
  hints: string[]; // first 5 chars of displayName (or username) for authorized friends
}

export interface SectionPresenceResponse {
  bySection: Record<number, FriendPresenceCount>;
  byOffering: Record<number, FriendPresenceCount>;
}

export interface StudentSocialSummary {
  id: string;
  username: string;
  displayName: string | null;
  relationship: RelationshipState;
  followersCount: number;
  followingCount: number;
}

export interface ExamScheduleEntry {
  offeringId: number;
  courseCode: string;
  courseTitle: string;
  examType: 'midsemester' | 'comprehensive';
  sectionCode: string | null;
  dateLabel: string;
  timeLabel: string;
  examDate: string | null;
  startMinute: number | null;
  endMinute: number | null;
  isComplete: boolean;
  hasClash: boolean;
}

export interface ExamScheduleSummary {
  includedCourseCount: number;
  midsemester: ExamScheduleEntry[];
  comprehensive: ExamScheduleEntry[];
}
