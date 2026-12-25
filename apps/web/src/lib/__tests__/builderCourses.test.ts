import type { CatalogueCourse } from '@coursekit/shared';
import { describe, expect, it } from 'vitest';
import { filterBuilderSidebarCourses } from '../builderCourses.js';

function makeCourse(offeringId: number, code: string, title: string): CatalogueCourse {
  return {
    offeringId,
    courseId: offeringId,
    code,
    title,
    computerCode: String(1000 + offeringId),
    lectureHours: 3,
    practicalHours: 0,
    units: 3,
    examInfoComplete: true,
    sections: [],
    exams: [],
  };
}

describe('filterBuilderSidebarCourses', () => {
  const cs211 = makeCourse(1, 'CS F211', 'DATA STRUCTURES & ALGO');
  const math211 = makeCourse(2, 'MATH F211', 'MATHEMATICS III');
  const econ211 = makeCourse(3, 'ECON F211', 'PRINCIPLES OF ECONOMICS');
  const bio101 = makeCourse(4, 'BIO U101', 'INTRO TO BIO SCIENCES');
  const courses = [bio101, cs211, econ211, math211];
  const byOfferingId = new Map(courses.map((c) => [c.offeringId, c]));

  it('shows only selected and extra courses when search is empty (never unrelated catalogue or CDC courses)', () => {
    const res = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [{ offeringId: 3, position: 1 }, { offeringId: 2, position: 2 }],
      search: '',
      deptFilter: 'ALL',
    });

    expect(res.isSearching).toBe(false);
    expect(res.hasAnyDraftCourses).toBe(true);
    // Selected sorted first (CS F211), then extras in preserved order (ECON F211 #1, MATH F211 #2); BIO U101 excluded
    expect(res.items.map((i) => i.course.code)).toEqual(['CS F211', 'ECON F211', 'MATH F211']);
    expect(res.items[0]).toMatchObject({ isSelected: true, isExtra: false, extraPosition: null });
    expect(res.items[1]).toMatchObject({ isSelected: false, isExtra: true, extraPosition: 1 });
    expect(res.items[2]).toMatchObject({ isSelected: false, isExtra: true, extraPosition: 2 });
  });

  it('returns an empty list with hasAnyDraftCourses=false for an empty draft', () => {
    const res = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [],
      extras: [],
      search: '   ',
      deptFilter: 'ALL',
    });

    expect(res.isSearching).toBe(false);
    expect(res.hasAnyDraftCourses).toBe(false);
    expect(res.items).toEqual([]);
  });

  it('avoids duplicates when a course is both selected and in extras', () => {
    const res = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [{ offeringId: 1, position: 1 }, { offeringId: 3, position: 2 }],
      search: '',
      deptFilter: 'ALL',
    });

    expect(res.items.map((i) => i.course.code)).toEqual(['CS F211', 'ECON F211']);
    expect(res.items[0]).toMatchObject({ isSelected: true, isExtra: true, extraPosition: 1 });
    expect(res.items[1]).toMatchObject({ isSelected: false, isExtra: true, extraPosition: 2 });
  });

  it('searches the entire semester catalogue by code or title and returns to draft courses when cleared', () => {
    const searchByCode = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [],
      search: 'bio u101',
      deptFilter: 'ALL',
    });
    expect(searchByCode.isSearching).toBe(true);
    expect(searchByCode.items.map((i) => i.course.code)).toEqual(['BIO U101']);

    const searchByTitle = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [],
      search: 'economics',
      deptFilter: 'ALL',
    });
    expect(searchByTitle.items.map((i) => i.course.code)).toEqual(['ECON F211']);

    const cleared = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [],
      search: '',
      deptFilter: 'ALL',
    });
    expect(cleared.isSearching).toBe(false);
    expect(cleared.items.map((i) => i.course.code)).toEqual(['CS F211']);
  });

  it('applies department filtering in both default and search views and reflects draft switches', () => {
    const filteredDefault = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [{ offeringId: 3, position: 1 }],
      search: '',
      deptFilter: 'ECON',
    });
    expect(filteredDefault.items.map((i) => i.course.code)).toEqual(['ECON F211']);

    const filteredSearch = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 1 }],
      extras: [],
      search: '211',
      deptFilter: 'MATH',
    });
    expect(filteredSearch.items.map((i) => i.course.code)).toEqual(['MATH F211']);

    // Switching to another draft immediately updates visible courses
    const otherDraft = filterBuilderSidebarCourses({
      courses,
      byOfferingId,
      selections: [{ offeringId: 2 }],
      extras: [],
      search: '',
      deptFilter: 'ALL',
    });
    expect(otherDraft.items.map((i) => i.course.code)).toEqual(['MATH F211']);
  });
});
