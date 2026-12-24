import {
  SEMESTER_LABELS,
  getCourseExamStatus,
  type CatalogueCourse,
  type SectionPresenceResponse,
} from '@coursekit/shared';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { FriendPresenceBadge } from '../components/FriendPresenceBadge';
import { useAuth } from '../context/AuthContext';
import { useCatalogue } from '../context/CatalogueContext';
import { api, type MandatoryDiscoveryResponse } from '../lib/api';

export function CataloguePage() {
  const { student } = useAuth();
  const { courses, semester, programmes } = useCatalogue();

  const [tab, setTab] = useState<'courses' | 'cdcs'>('courses');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [expandedOfferingId, setExpandedOfferingId] = useState<number | null>(null);
  const [presence, setPresence] = useState<SectionPresenceResponse>({
    bySection: {},
    byOffering: {},
  });

  useEffect(() => {
    api
      .getSectionPresence()
      .then(setPresence)
      .catch(() => {});
  }, []);

  // CDC Explorer state
  const [cdcMode, setCdcMode] = useState<'branch_only' | 'branch_batch_sem'>('branch_batch_sem');
  const [cdcBranch, setCdcBranch] = useState(student?.effectiveProgrammeCode ?? 'A7');
  const [cdcBatch, setCdcBatch] = useState(String(student?.admissionBatch ?? 2025));
  const [cdcSemester, setCdcSemester] = useState(student?.currentSemester ?? '2-2');
  const [cdcData, setCdcData] = useState<MandatoryDiscoveryResponse | null>(null);
  const [cdcLoading, setCdcLoading] = useState(false);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) {
      const dept = c.code.split(' ')[0];
      if (dept) set.add(dept);
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (deptFilter !== 'ALL' && !c.code.startsWith(`${deptFilter} `)) return false;
      if (!q) return true;
      return c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q);
    });
  }, [courses, search, deptFilter]);

  useEffect(() => {
    if (tab !== 'cdcs') return;
    let active = true;
    setCdcLoading(true);
    api
      .discoverMandatory({
        programmeCode: cdcBranch,
        admissionBatch: cdcMode === 'branch_batch_sem' ? Number(cdcBatch) : null,
        semesterLabel: cdcMode === 'branch_batch_sem' ? cdcSemester : null,
      })
      .then((res) => {
        if (active) setCdcData(res);
      })
      .finally(() => {
        if (active) setCdcLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, cdcMode, cdcBranch, cdcBatch, cdcSemester]);

  const formatMeetings = (course: CatalogueCourse, sec: CatalogueCourse['sections'][number]) => {
    const byRoomDays = new Map<string, number[]>();
    for (const m of sec.meetings) {
      const k = `${m.day.toUpperCase()} · ${m.room}`;
      const arr = byRoomDays.get(k) ?? [];
      arr.push(m.period);
      byRoomDays.set(k, arr);
    }
    return Array.from(byRoomDays.entries())
      .map(([k, ps]) => `${k} (P${Array.from(new Set(ps)).sort((a, b) => a - b).join(',')})`)
      .join(' · ');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-zinc-900">
              Course Catalogue & Mandatory Courses
            </h1>
            <p className="text-sm text-zinc-600 mt-0.5">
              {semester
                ? `${semester.academicYear} Semester ${semester.semesterNumber} · ${courses.length} courses offered`
                : 'Loading active semester...'}
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('courses')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'courses'
                  ? 'bg-[#3B5BDB] text-white'
                  : 'text-zinc-700 hover:bg-stone-100'
              }`}
            >
              Semester Catalogue ({courses.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('cdcs')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'cdcs' ? 'bg-[#3B5BDB] text-white' : 'text-zinc-700 hover:bg-stone-100'
              }`}
            >
              Mandatory Courses (CDCs)
            </button>
          </div>
        </div>

        {tab === 'courses' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by course code (e.g. CS F212) or title..."
                  className="w-full rounded-xl border border-stone-300 bg-white pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label="Filter by department"
                className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              >
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d === 'ALL' ? 'All Departments' : d}
                  </option>
                ))}
              </select>
            </div>

            <div className="text-xs text-zinc-500">
              Showing {Math.min(filteredCourses.length, 80)} of {filteredCourses.length} matching
              courses
            </div>

            <div className="space-y-2.5">
              {filteredCourses.slice(0, 80).map((course) => {
                const isExpanded = expandedOfferingId === course.offeringId;
                return (
                  <div
                    key={course.offeringId}
                    className="rounded-2xl border border-stone-200 bg-white overflow-hidden"
                  >
                    <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 hover:bg-stone-50/70 transition-colors">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOfferingId(isExpanded ? null : course.offeringId)
                        }
                        aria-expanded={isExpanded}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-code font-bold text-sm text-[#3B5BDB]">
                            {course.code}
                          </span>
                          <span className="font-semibold text-sm text-zinc-900 break-words">
                            {course.title}
                          </span>
                          {(() => {
                            const status = getCourseExamStatus(course);
                            if (status === 'incomplete') {
                              return (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                  <AlertTriangle className="w-3 h-3" /> Incomplete exam info
                                </span>
                              );
                            }
                            if (status === 'no_exam') {
                              return (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-100 text-zinc-600 border border-stone-200">
                                  No exam
                                </span>
                              );
                            }
                            return null;
                          })()}
                          <FriendPresenceBadge presence={presence.byOffering[course.offeringId]} />
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {course.units === 0 && (course.creditHours ?? 0) > 0
                            ? `${course.creditHours} CH`
                            : `${course.units} units`}{' '}
                          · {course.sections.length} sections (
                          {course.sections.filter((s) => s.component === 'lecture').length}L /{' '}
                          {course.sections.filter((s) => s.component === 'tutorial').length}T /{' '}
                          {course.sections.filter((s) => s.component === 'practical').length}P)
                        </div>
                      </button>
                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <Link
                          to={`/builder?add=${encodeURIComponent(course.code)}`}
                          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-indigo-50 text-[#3B5BDB] hover:bg-indigo-100 whitespace-nowrap"
                        >
                          Plan in Builder
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedOfferingId(isExpanded ? null : course.offeringId)
                          }
                          aria-label={isExpanded ? `Collapse ${course.code}` : `Expand ${course.code}`}
                          className="p-1 rounded-md text-zinc-500 hover:bg-stone-100 cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-stone-200 bg-stone-50/50 px-4 py-4 space-y-4">
                        <div className="grid sm:grid-cols-2 gap-3 text-xs">
                          <div className="rounded-xl border border-stone-200 bg-white p-3">
                            <div className="font-semibold text-zinc-700 mb-1">Mid-Semester Exam</div>
                            {course.exams.filter((e) => e.examType === 'midsemester').length > 0 ? (
                              <ul className="space-y-0.5 font-mono-code text-zinc-900">
                                {course.exams
                                  .filter((e) => e.examType === 'midsemester')
                                  .map((e) => (
                                    <li key={e.id}>
                                      {e.sectionCode ? `${e.sectionCode}: ` : ''}
                                      {e.rawNotation}
                                    </li>
                                  ))}
                              </ul>
                            ) : getCourseExamStatus(course) === 'no_exam' ? (
                              <span className="text-zinc-500">
                                No exam (project / lab / non-exam course)
                              </span>
                            ) : (
                              <span className="text-amber-700">Missing / not listed in catalogue</span>
                            )}
                          </div>
                          <div className="rounded-xl border border-stone-200 bg-white p-3">
                            <div className="font-semibold text-zinc-700 mb-1">
                              Comprehensive Exam
                            </div>
                            {course.exams.filter((e) => e.examType === 'comprehensive').length >
                            0 ? (
                              <ul className="space-y-0.5 font-mono-code text-zinc-900">
                                {course.exams
                                  .filter((e) => e.examType === 'comprehensive')
                                  .map((e) => (
                                    <li key={e.id}>
                                      {e.sectionCode ? `${e.sectionCode}: ` : ''}
                                      {e.rawNotation}
                                    </li>
                                  ))}
                              </ul>
                            ) : getCourseExamStatus(course) === 'no_exam' ? (
                              <span className="text-zinc-500">
                                No exam (project / lab / non-exam course)
                              </span>
                            ) : (
                              <span className="text-amber-700">Missing / not listed in catalogue</span>
                            )}
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
                          <table className="w-full text-xs">
                            <thead className="bg-stone-50 border-b border-stone-200 text-zinc-600">
                              <tr>
                                <th className="px-3 py-2 text-left">Section</th>
                                <th className="px-3 py-2 text-left">Type</th>
                                <th className="px-3 py-2 text-left">Instructor(s)</th>
                                <th className="px-3 py-2 text-left">Schedule & Room</th>
                                <th className="px-3 py-2 text-left">Friends</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                              {course.sections.map((sec) => (
                                <tr key={sec.id}>
                                  <td className="px-3 py-2 font-mono-code font-bold">
                                    {sec.sectionCode}
                                  </td>
                                  <td className="px-3 py-2 capitalize text-zinc-600">
                                    {sec.component}
                                  </td>
                                  <td className="px-3 py-2 text-zinc-800">
                                    {sec.instructors.join(', ') || 'TBA'}
                                  </td>
                                  <td className="px-3 py-2 font-mono-code text-zinc-700">
                                    {formatMeetings(course, sec) || 'TBA'}
                                  </td>
                                  <td className="px-3 py-2">
                                    <FriendPresenceBadge presence={presence.bySection[sec.id]} />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCdcMode('branch_batch_sem')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      cdcMode === 'branch_batch_sem'
                        ? 'border-[#3B5BDB] bg-indigo-50 text-[#3B5BDB]'
                        : 'border-stone-200 text-zinc-700'
                    }`}
                  >
                    Branch + Batch + Semester
                  </button>
                  <button
                    type="button"
                    onClick={() => setCdcMode('branch_only')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      cdcMode === 'branch_only'
                        ? 'border-[#3B5BDB] bg-indigo-50 text-[#3B5BDB]'
                        : 'border-stone-200 text-zinc-700'
                    }`}
                  >
                    Branch Alone (All Semesters)
                  </button>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${
                    cdcData?.hasVerifiedBatchCurriculum
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {cdcData?.hasVerifiedBatchCurriculum ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verified Curriculum
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" /> Unverified Community Reference
                    </>
                  )}
                </span>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">Branch</label>
                  <select
                    value={cdcBranch}
                    onChange={(e) => setCdcBranch(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                  >
                    {programmes.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                {cdcMode === 'branch_batch_sem' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        Admission Batch
                      </label>
                      <input
                        type="number"
                        value={cdcBatch}
                        onChange={(e) => setCdcBatch(e.target.value)}
                        min={2018}
                        max={2030}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        Semester
                      </label>
                      <select
                        value={cdcSemester}
                        onChange={(e) => setCdcSemester(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                      >
                        {SEMESTER_LABELS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              {cdcData?.notice && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>{cdcData.notice}</span>
                </div>
              )}
            </div>

            {cdcLoading ? (
              <div className="text-sm text-zinc-500 py-8 text-center">Loading CDCs...</div>
            ) : cdcData && cdcData.requirements.length > 0 ? (
              <div className="space-y-3">
                {Array.from(
                  cdcData.requirements.reduce((map, req) => {
                    const arr = map.get(req.semesterLabel) ?? [];
                    arr.push(req);
                    map.set(req.semesterLabel, arr);
                    return map;
                  }, new Map<string, typeof cdcData.requirements>()),
                ).map(([semLabel, reqs]) => (
                  <div
                    key={semLabel}
                    className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2.5"
                  >
                    <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#3B5BDB]" />
                      Semester {semLabel}
                    </h3>
                    <div className="divide-y divide-stone-100">
                      {reqs.map((req) => (
                        <div
                          key={req.id}
                          className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {req.options.map((opt, idx) => (
                                <span
                                  key={opt.courseCode}
                                  className="inline-flex items-center gap-1.5"
                                >
                                  {idx > 0 && (
                                    <span className="text-xs font-bold text-indigo-700">OR</span>
                                  )}
                                  <span className="font-mono-code text-xs font-bold px-2 py-0.5 rounded bg-stone-100 text-zinc-900">
                                    {opt.courseCode}
                                  </span>
                                  {opt.courseTitle && (
                                    <span className="text-xs text-zinc-700">
                                      {opt.courseTitle}
                                    </span>
                                  )}
                                </span>
                              ))}
                            </div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {req.requirementType === 'alternative'
                                ? 'Alternative requirement (either course satisfies)'
                                : 'Single course requirement'}{' '}
                              · {req.isVerified ? 'Verified' : 'Unverified community reference'}
                            </div>
                          </div>
                          {req.options.some((o) => o.offeredInActiveSemester) ? (
                            <Link
                              to={`/builder?add=${encodeURIComponent(req.options.find((o) => o.offeredInActiveSemester)?.courseCode ?? '')}`}
                              className="text-xs font-semibold text-[#3B5BDB] hover:underline shrink-0"
                            >
                              Plan in Builder →
                            </Link>
                          ) : (
                            <span className="text-[11px] text-zinc-400">
                              Not offered in active semester
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-zinc-500">
                No CDC entries found for this selection in the reference dataset.
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
