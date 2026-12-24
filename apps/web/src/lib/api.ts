import type {
  AdjustmentSuggestionResult,
  CatalogueResponse,
  ClashAnalysis,
  CourseReplacementResult,
  DegreeType,
  MandatoryRequirement,
  ProgrammeInfo,
  SectionPresenceResponse,
  SemesterLabel,
  StudentPrivateProfile,
  StudentSocialSummary,
  TimetableDetail,
  TimetableSummary,
  TimetableVisibility,
} from '@coursekit/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 204 || res.status === 304) {
    return undefined as T;
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : {};

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error ?? 'REQUEST_FAILED',
      data.message ?? `Request failed (${res.status})`,
      data.details,
    );
  }

  return data as T;
}

export interface AuthConfig {
  googleEnabled: boolean;
  devAuthEnabled: boolean;
  allowedDomain: string;
}

export interface DevAccountSummary {
  username: string;
  email: string;
  admission_batch: number;
  degree_type: string | null;
  effective_programme_code: string | null;
  current_semester: string | null;
  onboarding_completed: boolean;
}

export interface MandatoryDiscoveryResponse {
  programmeCode: string | null;
  admissionBatch: number | null;
  semesterLabel: string | null;
  hasVerifiedBatchCurriculum: boolean;
  notice: string;
  requirements: MandatoryRequirement[];
}

export const api = {
  getAuthConfig: () => apiFetch<AuthConfig>('/api/auth/config'),
  getMe: () => apiFetch<{ student: StudentPrivateProfile }>('/api/auth/me'),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getDevAccounts: () => apiFetch<{ accounts: DevAccountSummary[] }>('/api/auth/dev/accounts'),
  devLogin: (email: string) =>
    apiFetch<{ student: StudentPrivateProfile }>('/api/auth/dev/login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  completeOnboarding: (payload: {
    degreeType: DegreeType;
    primaryBranchCode: string;
    secondaryBranchCode?: string | null;
    currentSemester: SemesterLabel;
  }) =>
    apiFetch<{ student: StudentPrivateProfile }>('/api/profile/onboarding', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  updateSettings: (payload: {
    degreeType?: DegreeType;
    primaryBranchCode?: string;
    secondaryBranchCode?: string | null;
    currentSemester?: SemesterLabel;
    timetableVisibility?: TimetableVisibility;
    shareDrafts?: boolean;
  }) =>
    apiFetch<{ student: StudentPrivateProfile }>('/api/profile/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getCatalogue: () => apiFetch<CatalogueResponse>('/api/catalogue'),
  getProgrammes: () => apiFetch<{ programmes: ProgrammeInfo[] }>('/api/programmes'),
  discoverMandatory: (params: {
    programmeCode: string;
    admissionBatch?: number | null;
    semesterLabel?: string | null;
  }) => {
    const qs = new URLSearchParams({ programmeCode: params.programmeCode });
    if (params.admissionBatch) qs.set('admissionBatch', String(params.admissionBatch));
    if (params.semesterLabel) qs.set('semesterLabel', params.semesterLabel);
    return apiFetch<MandatoryDiscoveryResponse>(`/api/curriculum/mandatory?${qs.toString()}`);
  },
  getMyRecommendations: () =>
    apiFetch<MandatoryDiscoveryResponse>('/api/curriculum/my-recommendations'),

  listTimetables: () => apiFetch<{ timetables: TimetableSummary[] }>('/api/timetables'),
  createTimetable: (name: string, makeMain = false) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>('/api/timetables', {
      method: 'POST',
      body: JSON.stringify({ name, makeMain }),
    }),
  getTimetable: (id: string) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(`/api/timetables/${id}`),
  updateTimetableMeta: (
    id: string,
    payload: { name?: string; isMain?: boolean; expectedVersion?: number },
  ) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(`/api/timetables/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  duplicateTimetable: (id: string, name?: string) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(
      `/api/timetables/${id}/duplicate`,
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      },
    ),
  deleteTimetable: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/timetables/${id}`, { method: 'DELETE' }),

  replaceSelections: (
    id: string,
    selections: { offeringId: number; sectionId: number }[],
    expectedVersion?: number,
    preserveConfirmedRegistrations = false,
  ) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(
      `/api/timetables/${id}/sections`,
      {
        method: 'PUT',
        body: JSON.stringify({ selections, expectedVersion, preserveConfirmedRegistrations }),
      },
    ),

  replaceExtras: (
    id: string,
    extras: { offeringId: number; note?: string | null }[],
    expectedVersion?: number,
  ) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(
      `/api/timetables/${id}/extras`,
      {
        method: 'PUT',
        body: JSON.stringify({ extras, expectedVersion }),
      },
    ),

  startRegistration: (sourceDraftId: string, name?: string) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(
      '/api/timetables/start-registration',
      {
        method: 'POST',
        body: JSON.stringify({ sourceDraftId, name }),
      },
    ),

  updateRegistrations: (
    id: string,
    updates: { sectionId: number; isRegistered: boolean }[],
    expectedVersion?: number,
  ) =>
    apiFetch<{ timetable: TimetableDetail; analysis: ClashAnalysis }>(
      `/api/timetables/${id}/registrations`,
      {
        method: 'PATCH',
        body: JSON.stringify({ updates, expectedVersion }),
      },
    ),

  suggestAdjustments: (id: string, unavailableSectionIds: number[]) =>
    apiFetch<{ suggestions: AdjustmentSuggestionResult }>(
      `/api/timetables/${id}/suggest-adjustments`,
      {
        method: 'POST',
        body: JSON.stringify({ unavailableSectionIds }),
      },
    ),

  suggestCourseReplacements: (id: string, unavailableOfferingId: number) =>
    apiFetch<{ result: CourseReplacementResult }>(
      `/api/timetables/${id}/suggest-course-replacements`,
      {
        method: 'POST',
        body: JSON.stringify({ unavailableOfferingId }),
      },
    ),

  getSectionPresence: () => apiFetch<SectionPresenceResponse>('/api/social/section-presence'),

  getSocialMe: () =>
    apiFetch<{
      followersCount: number;
      followingCount: number;
      following: StudentSocialSummary[];
    }>('/api/social/me'),

  searchStudents: (q: string) =>
    apiFetch<{ results: StudentSocialSummary[] }>(
      `/api/social/search?q=${encodeURIComponent(q)}&limit=30`,
    ),

  followStudent: (username: string) =>
    apiFetch<{ student: StudentSocialSummary }>(
      `/api/social/follow/${encodeURIComponent(username)}`,
      { method: 'POST' },
    ),

  unfollowStudent: (username: string) =>
    apiFetch<{ student: StudentSocialSummary }>(
      `/api/social/follow/${encodeURIComponent(username)}`,
      { method: 'DELETE' },
    ),

  getSharedTimetables: (username: string) =>
    apiFetch<{
      student: StudentSocialSummary;
      shareDrafts: boolean;
      timetables: { timetable: TimetableDetail; analysis: ClashAnalysis }[];
    }>(`/api/social/students/${encodeURIComponent(username)}/timetables`),
};
