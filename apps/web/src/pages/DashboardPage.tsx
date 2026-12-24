import { analyzeTimetable, type ClashAnalysis, type TimetableDetail } from '@coursekit/shared';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarRange,
  CheckCircle2,
  CheckSquare,
  Info,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ClashSummaryPanel } from '../components/ClashSummaryPanel';
import { useAuth } from '../context/AuthContext';
import { useCatalogue } from '../context/CatalogueContext';
import { api, type MandatoryDiscoveryResponse } from '../lib/api';

export function DashboardPage() {
  const { student } = useAuth();
  const { semester, byOfferingId, programmeByCode } = useCatalogue();
  const [mainTimetable, setMainTimetable] = useState<TimetableDetail | null>(null);
  const [draftCount, setDraftCount] = useState(0);
  const [recommendations, setRecommendations] = useState<MandatoryDiscoveryResponse | null>(null);
  const [socialStats, setSocialStats] = useState<{ followersCount: number; followingCount: number } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ttRes, recRes, socRes] = await Promise.all([
          api.listTimetables(),
          api.getMyRecommendations().catch(() => null),
          api.getSocialMe().catch(() => null),
        ]);
        if (!active) return;
        setDraftCount(ttRes.timetables.length);
        setRecommendations(recRes);
        if (socRes) {
          setSocialStats({
            followersCount: socRes.followersCount,
            followingCount: socRes.followingCount,
          });
        }
        const mainSummary = ttRes.timetables.find((t) => t.isMain) ?? ttRes.timetables[0];
        if (mainSummary) {
          const detail = await api.getTimetable(mainSummary.id);
          if (active) setMainTimetable(detail.timetable);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const analysis: ClashAnalysis | null = useMemo(() => {
    if (!mainTimetable) return null;
    return analyzeTimetable(mainTimetable.selections, byOfferingId);
  }, [mainTimetable, byOfferingId]);

  const selectedCourseCodes = useMemo(() => {
    const s = new Set<string>();
    for (const sel of mainTimetable?.selections ?? []) {
      const c = byOfferingId.get(sel.offeringId);
      if (c) s.add(c.code);
    }
    return s;
  }, [mainTimetable, byOfferingId]);

  const progInfo = student?.effectiveProgrammeCode
    ? programmeByCode.get(student.effectiveProgrammeCode)
    : null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900">
              Welcome back, <span className="font-mono-code text-[#3B5BDB]">{student?.username}</span>
            </h1>
            <p className="text-sm text-zinc-600 mt-1">
              Batch {student?.admissionBatch} ·{' '}
              {progInfo ? `${progInfo.code} (${progInfo.name})` : student?.effectiveProgrammeCode}{' '}
              · Semester {student?.currentSemester}
              {student?.degreeType === 'awaiting_dual' && ' · Awaiting 2nd-degree allocation'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/builder"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC2] text-white text-sm font-semibold px-4 py-2 transition-colors"
            >
              <CalendarRange className="w-4 h-4" />
              Open Builder
            </Link>
            <Link
              to="/register"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-zinc-800 text-sm font-semibold px-4 py-2 transition-colors"
            >
              <CheckSquare className="w-4 h-4 text-emerald-600" />
              Registration
            </Link>
          </div>
        </div>

        {/* Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="text-xs font-medium text-zinc-500">Main Timetable Courses</div>
            <div className="text-2xl font-extrabold mt-1">
              {loading ? '—' : `${analysis?.distinctCourseCount ?? 0} / 8`}
            </div>
            <div className="text-xs text-zinc-500 mt-1">
              {analysis?.totalUnits ?? 0} total units · {mainTimetable?.extraCount ?? 0} extras
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="text-xs font-medium text-zinc-500">Confirmed Sections</div>
            <div className="text-2xl font-extrabold mt-1 text-emerald-700">
              {loading
                ? '—'
                : `${mainTimetable?.registeredSectionCount ?? 0} / ${mainTimetable?.sectionCount ?? 0}`}
            </div>
            <div className="text-xs text-zinc-500 mt-1">
              {mainTimetable?.isRegistrationCopy ? 'Registration mode active' : 'Draft planning mode'}
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="text-xs font-medium text-zinc-500">Saved Drafts</div>
            <div className="text-2xl font-extrabold mt-1">{loading ? '—' : draftCount}</div>
            <div className="text-xs text-zinc-500 mt-1">
              Main: <span className="font-medium text-zinc-700">{mainTimetable?.name ?? 'None'}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="text-xs font-medium text-zinc-500">Campus Network</div>
            <div className="text-2xl font-extrabold mt-1">
              {socialStats ? `${socialStats.followersCount} / ${socialStats.followingCount}` : '—'}
            </div>
            <div className="text-xs text-zinc-500 mt-1">
              Followers / Following ·{' '}
              <Link to="/social" className="text-[#3B5BDB] hover:underline">
                View
              </Link>
            </div>
          </div>
        </div>

        {analysis && <ClashSummaryPanel analysis={analysis} />}

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Mandatory Course Checklist */}
          <section className="lg:col-span-7 rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-base text-zinc-900 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#3B5BDB]" />
                  Mandatory Courses (CDC Checklist)
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Based on {student?.effectiveProgrammeCode} · Semester {student?.currentSemester}
                </p>
              </div>
              <span
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                  recommendations?.hasVerifiedBatchCurriculum
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {recommendations?.hasVerifiedBatchCurriculum
                  ? 'Verified Curriculum'
                  : 'Community Reference (Unverified)'}
              </span>
            </div>

            {recommendations?.notice && (
              <div className="rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs text-zinc-600 flex items-start gap-2">
                <Info className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                <span>{recommendations.notice}</span>
              </div>
            )}

            {recommendations && recommendations.requirements.length > 0 ? (
              <ul className="divide-y divide-stone-100">
                {recommendations.requirements.map((req) => {
                  const isInTimetable = req.options.some((o) =>
                    selectedCourseCodes.has(o.courseCode),
                  );
                  return (
                    <li
                      key={req.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {req.options.map((opt, idx) => (
                            <span key={opt.courseCode} className="inline-flex items-center gap-1">
                              {idx > 0 && (
                                <span className="text-xs font-semibold text-zinc-400">OR</span>
                              )}
                              <span className="font-mono-code font-bold text-xs px-2 py-0.5 rounded bg-stone-100 text-zinc-900">
                                {opt.courseCode}
                              </span>
                            </span>
                          ))}
                          {!req.options.some((o) => o.offeredInActiveSemester) && (
                            <span className="text-[11px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                              Not offered this sem
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {req.options
                            .map((o) => o.courseTitle)
                            .filter(Boolean)
                            .join(' / ') || 'Course title not in current semester catalogue'}
                        </div>
                      </div>
                      {isInTimetable ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Planned
                        </span>
                      ) : (
                        <Link
                          to={`/builder?add=${encodeURIComponent(req.options[0]?.courseCode ?? '')}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B5BDB] hover:underline shrink-0"
                        >
                          Add <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="text-sm text-zinc-500 py-6 text-center border border-dashed border-stone-200 rounded-xl">
                No CDC entries listed for {student?.effectiveProgrammeCode} semester{' '}
                {student?.currentSemester} in the community dataset.
              </div>
            )}
          </section>

          {/* Semester Key Dates & Shortcuts */}
          <aside className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
              <h2 className="font-bold text-base text-zinc-900 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#3B5BDB]" />
                Semester Timeline
              </h2>
              {semester ? (
                <ul className="space-y-2 text-xs">
                  {semester.dates.map((d) => (
                    <li
                      key={d.label}
                      className="flex items-center justify-between py-1.5 border-b last:border-b-0 border-stone-100"
                    >
                      <span className="text-zinc-700 font-medium">{d.label}</span>
                      <span className="font-mono-code font-semibold text-zinc-900">
                        {d.date}
                        {d.end ? ` → ${d.end}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500">Loading semester dates...</p>
              )}
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
              <h2 className="font-bold text-base text-zinc-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-violet-600" />
                Privacy & Social Quick Check
              </h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Timetable visibility:{' '}
                <strong className="text-zinc-900">
                  {student?.timetableVisibility === 'mutuals'
                    ? 'Mutual followers only'
                    : student?.timetableVisibility === 'followers'
                      ? 'Followers'
                      : 'No one (Private)'}
                </strong>
                . Sharing:{' '}
                <strong className="text-zinc-900">
                  {student?.shareDrafts ? 'Main + all drafts' : 'Main timetable only'}
                </strong>
                .
              </p>
              <div className="flex gap-3 pt-1">
                <Link to="/settings" className="text-xs font-semibold text-[#3B5BDB] hover:underline">
                  Update privacy settings
                </Link>
                <Link to="/social" className="text-xs font-semibold text-zinc-700 hover:underline">
                  Find classmates →
                </Link>
              </div>
              {analysis?.incompleteExamWarnings.length ? (
                <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>
                    {analysis.incompleteExamWarnings.length} course(s) in your main timetable have
                    incomplete exam info.
                  </span>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
