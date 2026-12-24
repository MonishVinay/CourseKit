import type { CatalogueCourse, ProgrammeInfo, SemesterInfo } from '@coursekit/shared';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';

interface CatalogueContextValue {
  semester: SemesterInfo | null;
  courses: CatalogueCourse[];
  programmes: ProgrammeInfo[];
  byOfferingId: Map<number, CatalogueCourse>;
  byCourseCode: Map<string, CatalogueCourse>;
  bySectionId: Map<number, { course: CatalogueCourse; section: CatalogueCourse['sections'][number] }>;
  programmeByCode: Map<string, ProgrammeInfo>;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

const CatalogueContext = createContext<CatalogueContextValue | null>(null);

export function CatalogueProvider({ children }: { children: React.ReactNode }) {
  const [semester, setSemester] = useState<SemesterInfo | null>(null);
  const [courses, setCourses] = useState<CatalogueCourse[]>([]);
  const [programmes, setProgrammes] = useState<ProgrammeInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, progRes] = await Promise.all([api.getCatalogue(), api.getProgrammes()]);
      setSemester(catRes.semester);
      setCourses(catRes.courses);
      setProgrammes(progRes.programmes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load course catalogue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const value = useMemo<CatalogueContextValue>(() => {
    const byOfferingId = new Map<number, CatalogueCourse>();
    const byCourseCode = new Map<string, CatalogueCourse>();
    const bySectionId = new Map<
      number,
      { course: CatalogueCourse; section: CatalogueCourse['sections'][number] }
    >();

    for (const c of courses) {
      byOfferingId.set(c.offeringId, c);
      byCourseCode.set(c.code, c);
      for (const s of c.sections) {
        bySectionId.set(s.id, { course: c, section: s });
      }
    }

    const programmeByCode = new Map<string, ProgrammeInfo>();
    for (const p of programmes) {
      programmeByCode.set(p.code, p);
    }

    return {
      semester,
      courses,
      programmes,
      byOfferingId,
      byCourseCode,
      bySectionId,
      programmeByCode,
      loading,
      error,
      reload: load,
    };
  }, [semester, courses, programmes, loading, error]);

  return <CatalogueContext.Provider value={value}>{children}</CatalogueContext.Provider>;
}

export function useCatalogue() {
  const ctx = useContext(CatalogueContext);
  if (!ctx) throw new Error('useCatalogue must be used inside CatalogueProvider');
  return ctx;
}
