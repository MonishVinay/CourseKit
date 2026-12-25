import type { CatalogueCourse, ExtraCourseItem, TimetableSelectionItem } from '@coursekit/shared';

export interface BuilderSidebarCourseItem {
  course: CatalogueCourse;
  isSelected: boolean;
  isExtra: boolean;
  extraPosition: number | null;
}

export interface FilterBuilderCoursesParams {
  courses: CatalogueCourse[];
  byOfferingId: ReadonlyMap<number, CatalogueCourse>;
  selections: Pick<TimetableSelectionItem, 'offeringId'>[];
  extras: Pick<ExtraCourseItem, 'offeringId' | 'position'>[];
  search: string;
  deptFilter: string;
}

export interface FilterBuilderCoursesResult {
  items: BuilderSidebarCourseItem[];
  isSearching: boolean;
  hasAnyDraftCourses: boolean;
}

export function filterBuilderSidebarCourses({
  courses,
  byOfferingId,
  selections,
  extras,
  search,
  deptFilter,
}: FilterBuilderCoursesParams): FilterBuilderCoursesResult {
  const selectedIds = new Set<number>();
  for (const sel of selections) {
    selectedIds.add(sel.offeringId);
  }

  const extraPositionByOfferingId = new Map<number, number>();
  extras.forEach((ext, idx) => {
    if (!extraPositionByOfferingId.has(ext.offeringId)) {
      extraPositionByOfferingId.set(ext.offeringId, idx + 1);
    }
  });

  const q = search.trim().toLowerCase();
  const isSearching = q.length > 0;
  const hasAnyDraftCourses = selectedIds.size > 0 || extraPositionByOfferingId.size > 0;

  const matchesDept = (course: CatalogueCourse) =>
    deptFilter === 'ALL' || course.code.startsWith(`${deptFilter} `);

  const toItem = (course: CatalogueCourse): BuilderSidebarCourseItem => ({
    course,
    isSelected: selectedIds.has(course.offeringId),
    isExtra: extraPositionByOfferingId.has(course.offeringId),
    extraPosition: extraPositionByOfferingId.get(course.offeringId) ?? null,
  });

  if (!isSearching) {
    const selectedCourses: CatalogueCourse[] = [];
    for (const offeringId of selectedIds) {
      const course = byOfferingId.get(offeringId);
      if (course) selectedCourses.push(course);
    }
    selectedCourses.sort((a, b) => a.code.localeCompare(b.code));

    const extraOnlyCourses: CatalogueCourse[] = [];
    const seenExtraIds = new Set<number>();
    for (const ext of extras) {
      if (selectedIds.has(ext.offeringId) || seenExtraIds.has(ext.offeringId)) continue;
      seenExtraIds.add(ext.offeringId);
      const course = byOfferingId.get(ext.offeringId);
      if (course) extraOnlyCourses.push(course);
    }

    const items = [...selectedCourses, ...extraOnlyCourses].filter(matchesDept).map(toItem);
    return {
      items,
      isSearching: false,
      hasAnyDraftCourses,
    };
  }

  const items = courses
    .filter(
      (c) =>
        matchesDept(c) && (c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)),
    )
    .map(toItem);

  return {
    items,
    isSearching: true,
    hasAnyDraftCourses,
  };
}
