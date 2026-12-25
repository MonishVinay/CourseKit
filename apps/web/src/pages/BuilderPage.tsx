import {
  MAX_TIMETABLE_COURSES,
  analyzeTimetable,
  buildExamScheduleSummary,
  getCourseExamStatus,
  previewSectionClash,
  type CatalogueCourse,
  type CatalogueSection,
  type SectionPresenceResponse,
  type TimetableDetail,
  type TimetableSummary,
} from '@coursekit/shared';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Columns3,
  Copy,
  Edit3,
  ListPlus,
  Plus,
  Rows3,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ClashSummaryPanel } from '../components/ClashSummaryPanel';
import { FriendPresenceBadge } from '../components/FriendPresenceBadge';
import { TimetableGrid, type PreviewGridSection } from '../components/TimetableGrid';
import { useCatalogue } from '../context/CatalogueContext';
import { api, ApiError, type MandatoryDiscoveryResponse } from '../lib/api';
import { filterBuilderSidebarCourses } from '../lib/builderCourses';
import { buildCourseColorMap } from '../lib/colors';

type DrawerTab = 'courses' | 'selected' | 'extras';

export function BuilderPage() {
  const { semester, courses, byOfferingId, byCourseCode } = useCatalogue();
  const [searchParams] = useSearchParams();

  const [summaries, setSummaries] = useState<TimetableSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TimetableDetail | null>(null);
  const [recommendations, setRecommendations] = useState<MandatoryDiscoveryResponse | null>(null);
  const [presence, setPresence] = useState<SectionPresenceResponse>({
    bySection: {},
    byOffering: {},
  });

  const [drawerTab, setDrawerTab] = useState<DrawerTab>('courses');
  const [gridOrientation, setGridOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const [search, setSearch] = useState(searchParams.get('add') ?? '');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [hideClashing, setHideClashing] = useState(false);
  const [expandedOfferingId, setExpandedOfferingId] = useState<number | null>(null);
  const [hoveredPreview, setHoveredPreview] = useState<{
    course: CatalogueCourse;
    section: CatalogueSection;
  } | null>(null);

  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Draft rename / create dialog state
  const [newDraftName, setNewDraftName] = useState('');
  const [showNewDraft, setShowNewDraftName] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState('');

  // Mandatory course removal confirmation modal
  const [pendingRemoval, setPendingRemoval] = useState<{
    offeringId: number;
    courseCode: string;
    nextSelections: { offeringId: number; sectionId: number }[];
  } | null>(null);

  // Timetable deletion confirmation modal
  const [pendingDeleteTimetable, setPendingDeleteTimetable] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deletingTimetable, setDeletingTimetable] = useState(false);

  const loadTimetables = useCallback(async (preferredId?: string) => {
    const [listRes, recRes, presRes] = await Promise.all([
      api.listTimetables(),
      api.getMyRecommendations().catch(() => null),
      api.getSectionPresence().catch(() => ({ bySection: {}, byOffering: {} })),
    ]);
    setSummaries(listRes.timetables);
    setRecommendations(recRes);
    setPresence(presRes);

    const target =
      listRes.timetables.find((t) => t.id === preferredId) ??
      listRes.timetables.find((t) => t.isMain) ??
      listRes.timetables[0];

    if (target) {
      setActiveId(target.id);
      const det = await api.getTimetable(target.id);
      setDetail(det.timetable);
    }
  }, []);

  useEffect(() => {
    void loadTimetables();
  }, [loadTimetables]);

  useEffect(() => {
    const addCode = searchParams.get('add');
    if (addCode) {
      const found = byCourseCode.get(addCode);
      if (found) {
        setSearch(addCode);
        setDrawerTab('courses');
        setExpandedOfferingId(found.offeringId);
      }
    }
  }, [searchParams, byCourseCode]);

  const switchTimetable = async (id: string) => {
    setErrorMsg(null);
    setActiveId(id);
    const det = await api.getTimetable(id);
    setDetail(det.timetable);
  };

  const analysis = useMemo(() => {
    if (!detail) return null;
    return analyzeTimetable(detail.selections, byOfferingId);
  }, [detail, byOfferingId]);

  const examSummary = useMemo(() => {
    if (!detail) return null;
    return buildExamScheduleSummary(detail.selections, byOfferingId, analysis ?? undefined);
  }, [detail, byOfferingId, analysis]);

  const mandatoryCourseCodes = useMemo(() => {
    const set = new Set<string>();
    for (const req of recommendations?.requirements ?? []) {
      for (const opt of req.options) {
        set.add(opt.courseCode);
      }
    }
    return set;
  }, [recommendations]);

  const selectedOfferingIds = useMemo(
    () => new Set((detail?.selections ?? []).map((s) => s.offeringId)),
    [detail?.selections],
  );
  const selectedSectionIds = useMemo(
    () => new Set((detail?.selections ?? []).map((s) => s.sectionId)),
    [detail?.selections],
  );

  const selectedCoursesGrouped = useMemo(() => {
    if (!detail) return [];
    const map = new Map<number, { course: CatalogueCourse; sectionIds: Set<number> }>();
    for (const sel of detail.selections) {
      const course = byOfferingId.get(sel.offeringId);
      if (!course) continue;
      let entry = map.get(course.offeringId);
      if (!entry) {
        entry = { course, sectionIds: new Set() };
        map.set(course.offeringId, entry);
      }
      entry.sectionIds.add(sel.sectionId);
    }
    return Array.from(map.values()).sort((a, b) => a.course.code.localeCompare(b.course.code));
  }, [detail, byOfferingId]);

  const colorMap = useMemo(
    () => buildCourseColorMap((detail?.selections ?? []).map((s) => s.offeringId)),
    [detail?.selections],
  );

  const previewSectionForGrid: PreviewGridSection | null = useMemo(() => {
    if (!hoveredPreview || !detail) return null;
    if (selectedSectionIds.has(hoveredPreview.section.id)) return null;
    const preview = previewSectionClash(
      detail.selections,
      { offeringId: hoveredPreview.course.offeringId, sectionId: hoveredPreview.section.id },
      byOfferingId,
    );
    return {
      course: hoveredPreview.course,
      section: hoveredPreview.section,
      preview,
    };
  }, [hoveredPreview, detail, selectedSectionIds, byOfferingId]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) {
      const dept = c.code.split(' ')[0];
      if (dept) set.add(dept);
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [courses]);

  const commitSelections = async (
    nextSelections: { offeringId: number; sectionId: number }[],
  ) => {
    if (!detail) return;
    setSaveStatus('saving');
    setErrorMsg(null);
    try {
      const res = await api.replaceSelections(detail.id, nextSelections, detail.version);
      setDetail(res.timetable);
      setSummaries((prev) =>
        prev.map((s) =>
          s.id === res.timetable.id
            ? {
                ...s,
                version: res.timetable.version,
                courseCount: res.timetable.courseCount,
                sectionCount: res.timetable.sectionCount,
              }
            : s,
        ),
      );
      setSaveStatus('saved');
    } catch (err) {
      setSaveStatus('error');
      if (err instanceof ApiError && err.status === 409) {
        await switchTimetable(detail.id);
      }
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save timetable changes.');
    }
  };

  const handleToggleSection = async (course: CatalogueCourse, sectionId: number) => {
    if (!detail) return;
    const isSelected = selectedSectionIds.has(sectionId);

    if (isSelected) {
      const next = detail.selections
        .filter((s) => s.sectionId !== sectionId)
        .map((s) => ({ offeringId: s.offeringId, sectionId: s.sectionId }));

      const remainingForCourse = next.some((s) => s.offeringId === course.offeringId);
      if (!remainingForCourse && mandatoryCourseCodes.has(course.code)) {
        setPendingRemoval({
          offeringId: course.offeringId,
          courseCode: course.code,
          nextSelections: next,
        });
        return;
      }

      await commitSelections(next);
    } else {
      const alreadyInTimetable = selectedOfferingIds.has(course.offeringId);
      if (!alreadyInTimetable && selectedOfferingIds.size >= MAX_TIMETABLE_COURSES) {
        setErrorMsg(
          `Maximum of ${MAX_TIMETABLE_COURSES} distinct courses reached. Remove a course or add "${course.code}" to Extra Courses instead.`,
        );
        return;
      }
      const next = [
        ...detail.selections.map((s) => ({ offeringId: s.offeringId, sectionId: s.sectionId })),
        { offeringId: course.offeringId, sectionId },
      ];
      await commitSelections(next);
    }
  };

  const handleRemoveCourseCompletely = async (course: CatalogueCourse) => {
    if (!detail) return;
    const next = detail.selections
      .filter((s) => s.offeringId !== course.offeringId)
      .map((s) => ({ offeringId: s.offeringId, sectionId: s.sectionId }));
    if (mandatoryCourseCodes.has(course.code)) {
      setPendingRemoval({
        offeringId: course.offeringId,
        courseCode: course.code,
        nextSelections: next,
      });
      return;
    }
    await commitSelections(next);
  };

  const handleRemoveSectionFromGrid = async (sectionId: number, offeringId: number) => {
    const course = byOfferingId.get(offeringId);
    if (!course) return;
    await handleToggleSection(course, sectionId);
  };

  const handleAddExtra = async (course: CatalogueCourse) => {
    if (!detail) return;
    if (detail.extras.some((e) => e.offeringId === course.offeringId)) return;
    setSaveStatus('saving');
    setErrorMsg(null);
    try {
      const nextExtras = [
        ...detail.extras.map((e) => ({ offeringId: e.offeringId, note: e.note })),
        { offeringId: course.offeringId, note: null },
      ];
      const res = await api.replaceExtras(detail.id, nextExtras, detail.version);
      setDetail(res.timetable);
      setSaveStatus('saved');
    } catch (err) {
      setSaveStatus('error');
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to update extra courses.');
    }
  };

  const handleMoveExtra = async (idx: number, dir: -1 | 1) => {
    if (!detail) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= detail.extras.length) return;
    const copy = [...detail.extras];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    setSaveStatus('saving');
    try {
      const res = await api.replaceExtras(
        detail.id,
        copy.map((e) => ({ offeringId: e.offeringId, note: e.note })),
        detail.version,
      );
      setDetail(res.timetable);
      setSaveStatus('saved');
    } catch (err) {
      setSaveStatus('error');
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to reorder extras.');
    }
  };

  const handleRemoveExtra = async (offeringId: number) => {
    if (!detail) return;
    setSaveStatus('saving');
    try {
      const res = await api.replaceExtras(
        detail.id,
        detail.extras
          .filter((e) => e.offeringId !== offeringId)
          .map((e) => ({ offeringId: e.offeringId, note: e.note })),
        detail.version,
      );
      setDetail(res.timetable);
      setSaveStatus('saved');
    } catch (err) {
      setSaveStatus('error');
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to remove extra course.');
    }
  };

  const handleCreateDraft = async () => {
    const name = newDraftName.trim();
    if (!name) return;
    const res = await api.createTimetable(name, false);
    setNewDraftName('');
    setShowNewDraftName(false);
    await loadTimetables(res.timetable.id);
  };

  const handleDuplicate = async () => {
    if (!detail) return;
    const res = await api.duplicateTimetable(detail.id);
    await loadTimetables(res.timetable.id);
  };

  const handleSetMain = async () => {
    if (!detail) return;
    await api.updateTimetableMeta(detail.id, { isMain: true, expectedVersion: detail.version });
    await loadTimetables(detail.id);
  };

  const handleRenameSubmit = async () => {
    if (!detail || !renameText.trim()) return;
    await api.updateTimetableMeta(detail.id, {
      name: renameText.trim(),
      expectedVersion: detail.version,
    });
    setRenaming(false);
    await loadTimetables(detail.id);
  };

  const handleRequestDeleteDraft = () => {
    if (!detail) return;
    if (summaries.length <= 1) {
      setErrorMsg('Keep at least one timetable draft.');
      return;
    }
    setPendingDeleteTimetable({ id: detail.id, name: detail.name });
  };

  const handleConfirmDeleteDraft = async () => {
    if (!pendingDeleteTimetable) return;
    if (summaries.length <= 1) {
      setPendingDeleteTimetable(null);
      setErrorMsg('Keep at least one timetable draft.');
      return;
    }
    setDeletingTimetable(true);
    setErrorMsg(null);
    try {
      await api.deleteTimetable(pendingDeleteTimetable.id);
      setPendingDeleteTimetable(null);
      await loadTimetables();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to delete timetable.');
    } finally {
      setDeletingTimetable(false);
    }
  };

  const sidebarCourseResult = useMemo(
    () =>
      filterBuilderSidebarCourses({
        courses,
        byOfferingId,
        selections: detail?.selections ?? [],
        extras: detail?.extras ?? [],
        search,
        deptFilter,
      }),
    [courses, byOfferingId, detail?.selections, detail?.extras, search, deptFilter],
  );

  const visibleSidebarCourses = useMemo(
    () =>
      sidebarCourseResult.isSearching
        ? sidebarCourseResult.items.slice(0, 60)
        : sidebarCourseResult.items,
    [sidebarCourseResult],
  );

  const formatSectionSchedule = (sec: CatalogueCourse['sections'][number]) => {
    const map = new Map<string, number[]>();
    for (const m of sec.meetings) {
      const k = `${m.day.toUpperCase()} · ${m.room}`;
      const arr = map.get(k) ?? [];
      arr.push(m.period);
      map.set(k, arr);
    }
    return Array.from(map.entries())
      .map(([k, ps]) => `${k} P${Array.from(new Set(ps)).sort((a, b) => a - b).join(',')}`)
      .join(', ');
  };

  const renderPreClashBadge = (course: CatalogueCourse, sec: CatalogueSection) => {
    if (!detail) return null;
    if (selectedSectionIds.has(sec.id)) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
          <CheckCircle2 className="w-2.5 h-2.5" /> Added
        </span>
      );
    }
    const preview = previewSectionClash(
      detail.selections,
      { offeringId: course.offeringId, sectionId: sec.id },
      byOfferingId,
    );
    if (!preview.willClash) {
      return (
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
          No clash
        </span>
      );
    }
    const parts: string[] = [];
    if (preview.classClashes.length > 0) {
      const first = preview.classClashes[0];
      parts.push(
        `Class clash: ${first.withCourseCode} ${first.withSectionCode} (${first.day.toUpperCase()} P${first.period})`,
      );
    }
    if (preview.examClashes.length > 0) {
      const firstEx = preview.examClashes[0];
      parts.push(
        `${firstEx.examType === 'midsemester' ? 'Midsem' : 'Compre'} clash: ${firstEx.withCourseCode}`,
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300">
        <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
        {parts.join(' · ')}
      </span>
    );
  };

  return (
    <AppShell wide>
      <div className="space-y-4">
        {/* Chrono-style Compact Studio Top Bar */}
        <div className="rounded-2xl border border-stone-200 bg-white px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3 shadow-2xs min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <select
              id="draft-switcher"
              value={activeId ?? ''}
              onChange={(e) => void switchTimetable(e.target.value)}
              aria-label="Active timetable draft"
              className="max-w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm font-bold text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {summaries.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.isMain ? '(Main)' : ''} {t.isRegistrationCopy ? '[Reg]' : ''}
                </option>
              ))}
            </select>

            {detail?.isMain && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-[#3B5BDB] border border-indigo-200">
                <Star className="w-3 h-3 fill-current" /> Main
              </span>
            )}

            <span
              className={`font-mono-code text-xs font-bold px-2.5 py-1 rounded-full border ${
                selectedOfferingIds.size >= MAX_TIMETABLE_COURSES
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : 'bg-stone-50 text-zinc-700 border-stone-200'
              }`}
            >
              {selectedOfferingIds.size} / {MAX_TIMETABLE_COURSES} courses ·{' '}
              {analysis?.totalUnits ?? 0} units
            </span>

            <span className="text-xs text-zinc-500">
              {saveStatus === 'saving'
                ? 'Saving...'
                : saveStatus === 'saved'
                  ? 'Saved'
                  : saveStatus === 'error'
                    ? 'Save error'
                    : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Horizontal / Vertical Grid Toggle (Chrono style) */}
            <div className="hidden md:inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 mr-1">
              <button
                type="button"
                onClick={() => setGridOrientation('vertical')}
                title="Vertical grid (Days as columns)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  gridOrientation === 'vertical'
                    ? 'bg-white text-[#3B5BDB] shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" /> Vertical
              </button>
              <button
                type="button"
                onClick={() => setGridOrientation('horizontal')}
                title="Horizontal grid (Days as rows)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  gridOrientation === 'horizontal'
                    ? 'bg-white text-[#3B5BDB] shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Rows3 className="w-3.5 h-3.5" /> Horizontal
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowNewDraftName((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Draft
            </button>
            <button
              type="button"
              onClick={() => {
                setRenameText(detail?.name ?? '');
                setRenaming((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" /> Rename
            </button>
            <button
              type="button"
              onClick={() => void handleDuplicate()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicate
            </button>
            {detail && !detail.isMain && (
              <button
                type="button"
                onClick={() => void handleSetMain()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#3B5BDB] hover:bg-[#324EC2] text-white text-xs font-semibold cursor-pointer"
              >
                <Star className="w-3.5 h-3.5" /> Set Main
              </button>
            )}
            <button
              type="button"
              onClick={handleRequestDeleteDraft}
              disabled={summaries.length <= 1}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
        </div>

        {showNewDraft && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 flex items-center gap-2">
            <input
              type="text"
              value={newDraftName}
              onChange={(e) => setNewDraftName(e.target.value)}
              placeholder="New draft name (e.g. Morning Labs Plan)"
              className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleCreateDraft()}
              className="rounded-lg bg-[#3B5BDB] text-white text-xs font-semibold px-3 py-2 cursor-pointer"
            >
              Create Draft
            </button>
          </div>
        )}

        {renaming && (
          <div className="rounded-xl border border-stone-300 bg-white p-3 flex items-center gap-2">
            <input
              type="text"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              placeholder="Draft name"
              className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleRenameSubmit()}
              className="rounded-lg bg-zinc-900 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold px-3 py-2 cursor-pointer"
            >
              Save Name
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-center justify-between gap-2"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {pendingRemoval && (
          <div
            role="dialog"
            aria-modal="true"
            className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>{pendingRemoval.courseCode}</strong> is listed as a mandatory course (CDC)
                for your academic profile. Remove it from this timetable anyway?
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPendingRemoval(null)}
                className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Keep Course
              </button>
              <button
                type="button"
                onClick={async () => {
                  const next = pendingRemoval.nextSelections;
                  setPendingRemoval(null);
                  await commitSelections(next);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer"
              >
                Remove Anyway
              </button>
            </div>
          </div>
        )}

        {/* Chrono-Style 2-Pane Split Studio */}
        <div className="flex flex-col lg:flex-row gap-5 items-start min-w-0">
          {/* Left Studio Drawer */}
          <aside className="w-full max-w-full lg:w-[410px] shrink-0 rounded-2xl border border-stone-200 bg-white shadow-2xs overflow-hidden lg:sticky lg:top-18">
            {/* Segmented Drawer Tabs */}
            <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50/70 p-1 gap-1">
              <button
                type="button"
                onClick={() => setDrawerTab('courses')}
                className={`py-2 px-1 sm:px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                  drawerTab === 'courses'
                    ? 'bg-white text-[#3B5BDB] shadow-2xs border border-stone-200'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Search Courses
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('selected')}
                className={`py-2 px-1 sm:px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                  drawerTab === 'selected'
                    ? 'bg-white text-[#3B5BDB] shadow-2xs border border-stone-200'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Selected ({selectedCoursesGrouped.length})
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('extras')}
                className={`py-2 px-1 sm:px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                  drawerTab === 'extras'
                    ? 'bg-white text-[#3B5BDB] shadow-2xs border border-stone-200'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                CDCs & Extras ({detail?.extras.length ?? 0})
              </button>
            </div>

            {drawerTab === 'courses' && (
              <div className="p-3.5 space-y-3">
                <div className="flex gap-2 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Code or title (e.g. CS F212)..."
                      className={`w-full rounded-xl border border-stone-300 pl-8 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB] ${
                        search ? 'pr-7' : 'pr-2.5'
                      }`}
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Clear course search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    value={deptFilter}
                    onChange={(e) => setDeptFilter(e.target.value)}
                    aria-label="Filter department"
                    className="rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d === 'ALL' ? 'All' : d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-600">
                  <span>Hover any section to preview on grid</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={hideClashing}
                      onChange={(e) => setHideClashing(e.target.checked)}
                      className="accent-[#3B5BDB]"
                    />
                    Hide clashing
                  </label>
                </div>

                <div className="max-h-[580px] overflow-y-auto space-y-2 pr-1" data-testid="builder-course-list">
                  {visibleSidebarCourses.length === 0 ? (
                    !sidebarCourseResult.isSearching && !sidebarCourseResult.hasAnyDraftCourses ? (
                      <div
                        data-testid="builder-courses-empty"
                        className="rounded-xl border border-dashed border-stone-200 p-6 text-center space-y-1.5 text-xs text-zinc-500"
                      >
                        <div className="font-semibold text-zinc-700">
                          No courses selected or added as extras yet
                        </div>
                        <p>
                          Search the semester catalogue above by course code or title to add
                          sections or save extras.
                        </p>
                      </div>
                    ) : (
                      <div
                        data-testid="builder-courses-no-results"
                        className="rounded-xl border border-dashed border-stone-200 p-6 text-center space-y-2 text-xs text-zinc-500"
                      >
                        <div>No matching courses found.</div>
                        {(search.trim() || deptFilter !== 'ALL') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearch('');
                              setDeptFilter('ALL');
                            }}
                            className="text-[#3B5BDB] font-semibold hover:underline cursor-pointer"
                          >
                            Reset search &amp; filter
                          </button>
                        )}
                      </div>
                    )
                  ) : (
                    visibleSidebarCourses.map(({ course, isSelected, isExtra, extraPosition }) => {
                      const isExpanded = expandedOfferingId === course.offeringId;
                      const isMandatory = mandatoryCourseCodes.has(course.code);

                      return (
                        <div
                          key={course.offeringId}
                          data-testid={`builder-course-card-${course.offeringId}`}
                          className={`rounded-xl border transition-colors ${
                            isSelected
                              ? 'border-indigo-300 bg-indigo-50/30'
                              : isExtra
                                ? 'border-violet-300 bg-violet-50/30'
                                : 'border-stone-200 bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOfferingId(isExpanded ? null : course.offeringId)
                            }
                            className="w-full px-3 py-2.5 text-left flex items-start justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono-code font-bold text-xs text-zinc-900">
                                  {course.code}
                                </span>
                                {isMandatory && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                                    CDC
                                  </span>
                                )}
                                {isSelected && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#3B5BDB] text-white">
                                    In Plan
                                  </span>
                                )}
                                {isExtra && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-100 text-violet-900">
                                    Extra #{extraPosition}
                                  </span>
                                )}
                                <FriendPresenceBadge
                                  presence={presence.byOffering[course.offeringId]}
                                  compact
                                />
                              </div>
                              <div className="text-xs text-zinc-600 truncate mt-0.5">
                                {course.title}
                              </div>
                            </div>
                            <span className="text-[11px] font-mono-code text-zinc-500 shrink-0">
                              {course.units === 0 && (course.creditHours ?? 0) > 0
                                ? `${course.creditHours}ch`
                                : `${course.units}u`}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="border-t border-stone-200 px-3 py-2.5 space-y-2.5 bg-white rounded-b-xl">
                              <div className="flex items-center justify-between text-[11px]">
                                {(() => {
                                  const examStatus = getCourseExamStatus(course);
                                  if (examStatus === 'complete') {
                                    return <span className="text-zinc-500">Midsem &amp; Compre listed</span>;
                                  }
                                  if (examStatus === 'no_exam') {
                                    return <span className="text-zinc-500">No exam for this course</span>;
                                  }
                                  return (
                                    <span className="text-amber-700 font-medium">
                                      Incomplete exam info
                                    </span>
                                  );
                                })()}
                                {isExtra ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveExtra(course.offeringId)}
                                    className="inline-flex items-center gap-1 text-rose-600 font-semibold hover:underline cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Remove Extra
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void handleAddExtra(course)}
                                    className="inline-flex items-center gap-1 text-[#3B5BDB] font-semibold hover:underline cursor-pointer"
                                  >
                                    <ListPlus className="w-3.5 h-3.5" /> Add to Extras
                                  </button>
                                )}
                              </div>

                            {course.sections.length === 0 ? (
                              <p className="text-[11px] text-zinc-500 italic">
                                No scheduled class sections listed (e.g. thesis/project).
                              </p>
                            ) : (
                              (['lecture', 'tutorial', 'practical'] as const).map((comp) => {
                                const secs = course.sections.filter((s) => s.component === comp);
                                if (secs.length === 0) return null;

                                const visibleSecs = hideClashing
                                  ? secs.filter((sec) => {
                                      if (selectedSectionIds.has(sec.id)) return true;
                                      if (!detail) return true;
                                      return !previewSectionClash(
                                        detail.selections,
                                        { offeringId: course.offeringId, sectionId: sec.id },
                                        byOfferingId,
                                      ).willClash;
                                    })
                                  : secs;

                                return (
                                  <div key={comp} className="space-y-1">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                                      {comp}s ({visibleSecs.length}/{secs.length})
                                    </div>
                                    <div className="space-y-1">
                                      {visibleSecs.map((sec) => {
                                        const checked = selectedSectionIds.has(sec.id);
                                        const preview =
                                          !checked && detail
                                            ? previewSectionClash(
                                                detail.selections,
                                                {
                                                  offeringId: course.offeringId,
                                                  sectionId: sec.id,
                                                },
                                                byOfferingId,
                                              )
                                            : null;

                                        return (
                                          <label
                                            key={sec.id}
                                            onMouseEnter={() =>
                                              !checked && setHoveredPreview({ course, section: sec })
                                            }
                                            onMouseLeave={() => setHoveredPreview(null)}
                                            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                                              checked
                                                ? 'border-[#3B5BDB] bg-indigo-50/70'
                                                : preview?.willClash
                                                  ? 'border-rose-200 bg-rose-50/40 hover:bg-rose-50/80'
                                                  : 'border-stone-200 hover:bg-stone-50'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() => void handleToggleSection(course, sec.id)}
                                              className="mt-0.5 accent-[#3B5BDB]"
                                            />
                                            <div className="min-w-0 flex-1 space-y-1">
                                              <div className="flex items-center justify-between gap-1">
                                                <span className="font-mono-code font-bold text-zinc-900">
                                                  {sec.sectionCode}
                                                </span>
                                                <span className="text-[10px] text-zinc-500 truncate">
                                                  {sec.instructors.join(', ') || 'TBA'}
                                                </span>
                                              </div>
                                              <div className="font-mono-code text-[10px] text-zinc-600">
                                                {formatSectionSchedule(sec) || 'TBA'}
                                              </div>
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                {renderPreClashBadge(course, sec)}
                                                <FriendPresenceBadge
                                                  presence={presence.bySection[sec.id]}
                                                />
                                              </div>
                                            </div>
                                          </label>
                                        );
                                      })}
                                      {visibleSecs.length === 0 && (
                                        <div className="text-[11px] text-rose-700 italic px-1">
                                          All {comp} sections clash with your current plan.
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {drawerTab === 'selected' && (
              <div className="p-3.5 max-h-[650px] overflow-y-auto space-y-3">
                {selectedCoursesGrouped.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-xs text-zinc-500">
                    No courses selected yet. Switch to <strong>Search Courses</strong> to pick
                    sections.
                  </div>
                ) : (
                  selectedCoursesGrouped.map(({ course, sectionIds }) => {
                    const theme = colorMap.get(course.offeringId);
                    const missingWarn = analysis?.missingComponentWarnings.find(
                      (w) => w.offeringId === course.offeringId,
                    );
                    return (
                      <div
                        key={course.offeringId}
                        className={`rounded-xl border bg-white p-3 space-y-2 ${
                          missingWarn ? 'border-amber-300' : 'border-stone-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${theme?.dot ?? 'bg-zinc-400'}`}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono-code font-bold text-xs text-zinc-900">
                                  {course.code}{' '}
                                  <span className="font-normal text-zinc-500">
                                    (
                                    {course.units === 0 && (course.creditHours ?? 0) > 0
                                      ? `${course.creditHours}ch`
                                      : `${course.units}u`}
                                    )
                                  </span>
                                </span>
                                <FriendPresenceBadge
                                  presence={presence.byOffering[course.offeringId]}
                                  compact
                                />
                              </div>
                              <div className="text-xs text-zinc-600 truncate">{course.title}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRemoveCourseCompletely(course)}
                            className="text-[11px] text-rose-600 hover:underline shrink-0 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>

                        {missingWarn && (
                          <div className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 text-[11px] text-amber-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>
                              Add missing{' '}
                              <strong className="capitalize">
                                {missingWarn.missingComponents.join(' & ')}
                              </strong>{' '}
                              section(s)
                            </span>
                          </div>
                        )}

                        {(['lecture', 'tutorial', 'practical'] as const).map((comp) => {
                          const allComp = course.sections.filter((s) => s.component === comp);
                          if (allComp.length === 0) return null;
                          return (
                            <div key={comp} className="space-y-1">
                              <div className="text-[10px] font-bold uppercase text-zinc-400">
                                {comp}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {allComp.map((sec) => {
                                  const active = sectionIds.has(sec.id);
                                  const preview =
                                    !active && detail
                                      ? previewSectionClash(
                                          // Simulate swapping within same component if 1 active, or adding
                                          detail.selections.filter(
                                            (s) =>
                                              !(
                                                s.offeringId === course.offeringId &&
                                                course.sections.find((x) => x.id === s.sectionId)
                                                  ?.component === comp
                                              ),
                                          ),
                                          { offeringId: course.offeringId, sectionId: sec.id },
                                          byOfferingId,
                                        )
                                      : null;

                                  return (
                                    <button
                                      key={sec.id}
                                      type="button"
                                      onMouseEnter={() =>
                                        !active && setHoveredPreview({ course, section: sec })
                                      }
                                      onMouseLeave={() => setHoveredPreview(null)}
                                      onClick={() => void handleToggleSection(course, sec.id)}
                                      title={
                                        active
                                          ? 'Click to remove section'
                                          : preview?.willClash
                                            ? 'Clashes with current timetable'
                                            : formatSectionSchedule(sec)
                                      }
                                      className={`font-mono-code text-[11px] font-semibold px-2 py-1 rounded-lg border cursor-pointer transition-colors ${
                                        active
                                          ? 'bg-[#3B5BDB] text-white border-[#3B5BDB]'
                                          : preview?.willClash
                                            ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                            : 'bg-stone-50 text-zinc-700 border-stone-200 hover:bg-indigo-50'
                                      }`}
                                    >
                                      {sec.sectionCode}
                                      {!active && preview?.willClash ? ' ⚠' : ''}
                                      {presence.bySection[sec.id]
                                        ? ` (${presence.bySection[sec.id].friendsCount}F)`
                                        : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {drawerTab === 'extras' && (
              <div className="p-3.5 max-h-[650px] overflow-y-auto space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                    <BookOpen className="w-3.5 h-3.5 text-[#3B5BDB]" />
                    Recommended CDCs
                  </div>
                  {recommendations && recommendations.requirements.length > 0 ? (
                    <div className="space-y-1.5">
                      {recommendations.requirements.map((req) => {
                        const firstCode = req.options[0]?.courseCode ?? '';
                        const inPlan = req.options.some((o) =>
                          o.offeringId ? selectedOfferingIds.has(o.offeringId) : false,
                        );
                        return (
                          <div
                            key={req.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-2.5 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono-code font-bold text-zinc-900">
                                {req.options.map((o) => o.courseCode).join(' / ')}
                              </span>
                            </div>
                            {inPlan ? (
                              <span className="text-[11px] font-semibold text-emerald-700">
                                Added
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const found = byCourseCode.get(firstCode);
                                  setSearch(firstCode);
                                  setDrawerTab('courses');
                                  if (found) setExpandedOfferingId(found.offeringId);
                                }}
                                className="text-[11px] font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
                              >
                                Pick sections →
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No CDCs listed for your current profile semester.
                    </p>
                  )}
                </div>

                <div className="border-t border-stone-200 pt-3 space-y-2">
                  <div>
                    <h3 className="text-xs font-bold text-zinc-900">
                      Ordered Extra Courses ({detail?.extras.length ?? 0})
                    </h3>
                    <p className="text-[11px] text-zinc-500">
                      Unlimited backup courses outside the 8-course limit & clash checker.
                    </p>
                  </div>
                  {detail && detail.extras.length > 0 ? (
                    <ul className="divide-y divide-stone-100">
                      {detail.extras.map((ext, idx) => {
                        const course = byOfferingId.get(ext.offeringId);
                        return (
                          <li
                            key={ext.offeringId}
                            className="py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-code font-bold text-zinc-400">
                                #{idx + 1}
                              </span>
                              <span className="font-mono-code font-bold text-zinc-900">
                                {course?.code ?? `Offering ${ext.offeringId}`}
                              </span>
                              <span className="text-zinc-500 truncate">{course?.title ?? ''}</span>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleMoveExtra(idx, -1)}
                                disabled={idx === 0}
                                aria-label="Move extra course up"
                                className="p-1 rounded hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleMoveExtra(idx, 1)}
                                disabled={idx === detail.extras.length - 1}
                                aria-label="Move extra course down"
                                className="p-1 rounded hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRemoveExtra(ext.offeringId)}
                                aria-label="Remove extra course"
                                className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="text-xs text-zinc-500 py-4 text-center border border-dashed border-stone-200 rounded-xl">
                      No extra courses queued. Use &ldquo;Add to Extras&rdquo; in Search Courses.
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>

          {/* Right Main Timetable Canvas */}
          <section className="flex-1 min-w-0 space-y-4 w-full max-w-full">
            {analysis && <ClashSummaryPanel analysis={analysis} />}

            {semester && detail && analysis ? (
              <TimetableGrid
                periods={semester.periods}
                selections={detail.selections}
                byOfferingId={byOfferingId}
                analysis={analysis}
                orientation={gridOrientation}
                previewSection={previewSectionForGrid}
                presenceBySection={presence.bySection}
                onRemoveSection={handleRemoveSectionFromGrid}
              />
            ) : (
              <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-zinc-500">
                Loading timetable...
              </div>
            )}

            {/* Selected Courses Exam Schedule Summary */}
            {examSummary && examSummary.includedCourseCount > 0 && (
              <div
                data-testid="exam-schedule-summary"
                className="rounded-2xl border border-stone-200 bg-white p-3 sm:p-4 space-y-4 min-w-0 max-w-full overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-xs uppercase tracking-wider text-zinc-600 flex items-center gap-1.5">
                    <CalendarDays className="w-3.5 h-3.5 text-[#3B5BDB]" />
                    Exam Schedule Summary ({examSummary.includedCourseCount}{' '}
                    {examSummary.includedCourseCount === 1 ? 'course' : 'courses'})
                  </h2>
                  <span className="text-[11px] text-zinc-500">
                    Sorted chronologically · Excludes no-exam courses
                  </span>
                </div>

                <div className="grid xl:grid-cols-2 gap-4 min-w-0">
                  {(
                    [
                      {
                        key: 'midsemester',
                        title: 'Mid-Semester Exams',
                        entries: examSummary.midsemester,
                      },
                      {
                        key: 'comprehensive',
                        title: 'Comprehensive Exams',
                        entries: examSummary.comprehensive,
                      },
                    ] as const
                  ).map((section) => (
                    <section
                      key={section.key}
                      aria-label={section.title}
                      className="rounded-xl border border-stone-200 bg-stone-50/50 p-3 space-y-2.5 min-w-0 max-w-full overflow-hidden"
                    >
                      <h3 className="text-xs font-bold text-zinc-800">{section.title}</h3>
                      <div className="overflow-x-auto max-w-full">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-stone-200 text-left text-zinc-500">
                              <th className="py-1.5 pr-2.5">Course</th>
                              <th className="py-1.5 pr-2.5">Course Name</th>
                              <th className="py-1.5 pr-2.5 whitespace-nowrap">Date</th>
                              <th className="py-1.5 whitespace-nowrap">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100">
                            {section.entries.map((entry, idx) => (
                              <tr
                                key={`${section.key}-${entry.offeringId}-${entry.sectionCode ?? idx}`}
                                className={entry.hasClash ? 'bg-rose-50/70' : undefined}
                              >
                                <td className="py-1.5 pr-2.5 font-mono-code font-bold text-zinc-900 whitespace-nowrap align-top">
                                  {entry.courseCode}
                                  {entry.hasClash && (
                                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold bg-rose-100 text-rose-800">
                                      Clash
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 pr-2.5 text-zinc-700 align-top">
                                  {entry.courseTitle}
                                </td>
                                <td
                                  className={`py-1.5 pr-2.5 font-mono-code whitespace-nowrap align-top ${
                                    entry.isComplete ? 'text-zinc-800' : 'text-amber-700'
                                  }`}
                                >
                                  {entry.dateLabel}
                                </td>
                                <td
                                  className={`py-1.5 font-mono-code align-top ${
                                    entry.isComplete ? 'text-zinc-700' : 'text-amber-700'
                                  }`}
                                >
                                  {entry.timeLabel}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {pendingDeleteTimetable && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-timetable-title"
              className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-5 shadow-xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 id="delete-timetable-title" className="text-base font-bold text-zinc-900">
                    Delete timetable
                  </h2>
                  <p className="text-sm text-zinc-600">
                    Are you sure you want to delete {pendingDeleteTimetable.name}? This action
                    cannot be undone.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeleteTimetable(null)}
                  disabled={deletingTimetable}
                  className="px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold text-zinc-800 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDeleteDraft()}
                  disabled={deletingTimetable}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {deletingTimetable ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
