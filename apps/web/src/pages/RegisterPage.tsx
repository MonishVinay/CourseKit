import {
  analyzeTimetable,
  type AdjustmentPlan,
  type AdjustmentSuggestionResult,
  type CourseReplacementPlan,
  type CourseReplacementResult,
  type SectionPresenceResponse,
  type TimetableDetail,
  type TimetableSummary,
} from '@coursekit/shared';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Circle,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { ClashSummaryPanel } from '../components/ClashSummaryPanel';
import { FriendPresenceBadge } from '../components/FriendPresenceBadge';
import { TimetableGrid } from '../components/TimetableGrid';
import { useCatalogue } from '../context/CatalogueContext';
import { api, ApiError } from '../lib/api';

type RightPanelMode =
  | { kind: 'idle' }
  | {
      kind: 'section';
      unavailableSectionIds: number[];
      suggestions: AdjustmentSuggestionResult;
    }
  | {
      kind: 'course';
      unavailableOfferingId: number;
      result: CourseReplacementResult;
    };

export function RegisterPage() {
  const { semester, byOfferingId } = useCatalogue();
  const [summaries, setSummaries] = useState<TimetableSummary[]>([]);
  const [selectedDraftId, setSelectedDraftId] = useState<string>('');
  const [activeRegTt, setActiveRegTt] = useState<TimetableDetail | null>(null);
  const [presence, setPresence] = useState<SectionPresenceResponse>({
    bySection: {},
    byOffering: {},
  });
  const [rightPanel, setRightPanel] = useState<RightPanelMode>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const loadData = useCallback(
    async (preferredId?: string) => {
      const [res, presRes] = await Promise.all([
        api.listTimetables(),
        api.getSectionPresence().catch(() => ({ bySection: {}, byOffering: {} })),
      ]);
      setSummaries(res.timetables);
      setPresence(presRes);

      if (!selectedDraftId && res.timetables.length > 0) {
        const nonReg = res.timetables.find((t) => !t.isRegistrationCopy) ?? res.timetables[0];
        setSelectedDraftId(nonReg.id);
      }

      const target =
        res.timetables.find((t) => t.id === preferredId) ??
        res.timetables.find((t) => t.isMain) ??
        res.timetables[0];
      if (target) {
        const det = await api.getTimetable(target.id);
        setActiveRegTt(det.timetable);
      }
    },
    [selectedDraftId],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const analysis = useMemo(() => {
    if (!activeRegTt) return null;
    return analyzeTimetable(activeRegTt.selections, byOfferingId);
  }, [activeRegTt, byOfferingId]);

  const groupedCourses = useMemo(() => {
    if (!activeRegTt) return [];
    const map = new Map<
      number,
      {
        offeringId: number;
        items: TimetableDetail['selections'];
      }
    >();
    for (const sel of activeRegTt.selections) {
      const arr = map.get(sel.offeringId)?.items ?? [];
      arr.push(sel);
      map.set(sel.offeringId, { offeringId: sel.offeringId, items: arr });
    }
    return Array.from(map.values());
  }, [activeRegTt]);

  const handleStartRegistration = async () => {
    if (!selectedDraftId) return;
    setBusy(true);
    setError(null);
    setRightPanel({ kind: 'idle' });
    try {
      const res = await api.startRegistration(selectedDraftId);
      setActiveRegTt(res.timetable);
      setStatusBanner(
        `Created "${res.timetable.name}" and set it as your Main timetable. Your original draft was preserved untouched.`,
      );
      await loadData(res.timetable.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start registration copy.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRegistered = async (sectionId: number, nextValue: boolean) => {
    if (!activeRegTt) return;
    setError(null);
    try {
      const res = await api.updateRegistrations(
        activeRegTt.id,
        [{ sectionId, isRegistered: nextValue }],
        activeRegTt.version,
      );
      setActiveRegTt(res.timetable);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update registration status.');
    }
  };

  const handleMarkCourseRegistered = async (offeringId: number, nextValue: boolean) => {
    if (!activeRegTt) return;
    const updates = activeRegTt.selections
      .filter((s) => s.offeringId === offeringId)
      .map((s) => ({ sectionId: s.sectionId, isRegistered: nextValue }));
    if (updates.length === 0) return;
    try {
      const res = await api.updateRegistrations(activeRegTt.id, updates, activeRegTt.version);
      setActiveRegTt(res.timetable);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update course registrations.');
    }
  };

  const handleFindSectionAlternatives = async (sectionIds: number[]) => {
    if (!activeRegTt) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.suggestAdjustments(activeRegTt.id, sectionIds);
      setRightPanel({
        kind: 'section',
        unavailableSectionIds: sectionIds,
        suggestions: res.suggestions,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to compute section alternatives.');
    } finally {
      setBusy(false);
    }
  };

  const handleFindCourseReplacements = async (offeringId: number) => {
    if (!activeRegTt) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.suggestCourseReplacements(activeRegTt.id, offeringId);
      setRightPanel({
        kind: 'course',
        unavailableOfferingId: offeringId,
        result: res.result,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to compute course swaps.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplySectionPlan = async (plan: AdjustmentPlan) => {
    if (!activeRegTt) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.replaceSelections(
        activeRegTt.id,
        plan.resultingSelections.map((s) => ({ offeringId: s.offeringId, sectionId: s.sectionId })),
        activeRegTt.version,
        true,
      );
      setActiveRegTt(res.timetable);
      setRightPanel({ kind: 'idle' });
      setStatusBanner(
        `Applied ${plan.totalChanges} section change(s) while preserving ${plan.preservedRegisteredCount} confirmed registration(s).`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to apply adjustment plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCourseSwap = async (plan: CourseReplacementPlan) => {
    if (!activeRegTt) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.replaceSelections(
        activeRegTt.id,
        plan.resultingSelections.map((s) => ({ offeringId: s.offeringId, sectionId: s.sectionId })),
        activeRegTt.version,
        true,
      );
      setActiveRegTt(res.timetable);
      setRightPanel({ kind: 'idle' });
      setStatusBanner(
        `Swapped ${plan.unavailableCourseCode} → ${plan.replacementCourseCode} while preserving all confirmed registrations.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to apply course swap.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell wide>
      <div className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-zinc-900">
              Manual Registration Workspace
            </h1>
            <p className="text-xs sm:text-sm text-zinc-600 mt-0.5">
              Track confirmed sections manually and view section or extra/friend course swaps right
              next to your weekly schedule.
            </p>
          </div>

          {/* Compact Start Registration Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2">
            <select
              value={selectedDraftId}
              onChange={(e) => setSelectedDraftId(e.target.value)}
              aria-label="Select draft for registration"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
            >
              {summaries.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.courseCount}c · {t.sectionCount}s)
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !selectedDraftId}
              onClick={() => void handleStartRegistration()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Start Registration
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-zinc-700 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#3B5BDB] shrink-0 mt-0.5" />
          <span>
            <strong>Manual workflow only:</strong> Coursekit never accesses, automates, or
            communicates with the BITS registration portal, and never claims live seat availability.
          </span>
        </div>

        {statusBanner && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 flex items-center justify-between">
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-900"
          >
            {error}
          </div>
        )}

        {activeRegTt && (
          /* 3-Column Layout: Checklist (Left) | Weekly Timetable (Center) | Compatible Alternatives (Right) */
          <div className="flex flex-col xl:flex-row gap-4 items-start">
            {/* LEFT: Registration Checklist */}
            <section className="w-full xl:w-[340px] shrink-0 rounded-2xl border border-stone-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-sm text-zinc-900">{activeRegTt.name}</h2>
                  <p className="text-xs text-zinc-500">
                    {activeRegTt.registeredSectionCount} / {activeRegTt.sectionCount} registered
                  </p>
                </div>
                {activeRegTt.isMain && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-[#3B5BDB]">
                    Main
                  </span>
                )}
              </div>

              <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                {groupedCourses.map(({ offeringId, items }) => {
                  const course = byOfferingId.get(offeringId);
                  if (!course) return null;
                  const allReg = items.every((i) => i.isRegistered);
                  const anyReg = items.some((i) => i.isRegistered);

                  return (
                    <div
                      key={offeringId}
                      className="rounded-xl border border-stone-200 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono-code font-bold text-xs text-zinc-900">
                              {course.code}
                            </span>
                            <FriendPresenceBadge
                              presence={presence.byOffering[offeringId]}
                              compact
                            />
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">{course.title}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleMarkCourseRegistered(offeringId, !allReg)}
                          className="text-[11px] font-semibold text-[#3B5BDB] hover:underline cursor-pointer shrink-0"
                        >
                          {allReg ? 'Unmark All' : 'Reg All'}
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {items.map((sel) => {
                          const sec = course.sections.find((s) => s.id === sel.sectionId);
                          if (!sec) return null;
                          return (
                            <div
                              key={sec.id}
                              className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-xs ${
                                sel.isRegistered
                                  ? 'border-emerald-400 bg-emerald-50/70'
                                  : 'border-stone-200 bg-stone-50/60'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  void handleToggleRegistered(sec.id, !sel.isRegistered)
                                }
                                className="flex items-center gap-1.5 text-left cursor-pointer min-w-0"
                              >
                                {sel.isRegistered ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                ) : (
                                  <Circle className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                )}
                                <span className="font-mono-code font-bold">{sec.sectionCode}</span>
                                <FriendPresenceBadge presence={presence.bySection[sec.id]} compact />
                              </button>

                              {!sel.isRegistered && (
                                <button
                                  type="button"
                                  onClick={() => void handleFindSectionAlternatives([sec.id])}
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 hover:text-amber-950 bg-amber-100/80 hover:bg-amber-200/80 px-1.5 py-1 rounded cursor-pointer shrink-0"
                                >
                                  <RefreshCw className="w-2.5 h-2.5" />
                                  Unavailable?
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {!anyReg && (
                        <button
                          type="button"
                          onClick={() => void handleFindCourseReplacements(offeringId)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 hover:bg-indigo-50 hover:border-indigo-300 text-zinc-700 hover:text-[#3B5BDB] text-[11px] font-semibold py-1.5 cursor-pointer transition-colors"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          Course Unavailable? (Swap via Extras / Friends)
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* CENTER: Live Weekly Schedule */}
            <section className="flex-1 min-w-0 w-full space-y-3">
              {analysis && <ClashSummaryPanel analysis={analysis} />}
              {semester && analysis && (
                <TimetableGrid
                  periods={semester.periods}
                  selections={activeRegTt.selections}
                  byOfferingId={byOfferingId}
                  analysis={analysis}
                  presenceBySection={presence.bySection}
                  readOnly
                />
              )}
            </section>

            {/* RIGHT: Compatible Alternatives & Course Swaps (directly beside the weekly schedule!) */}
            <aside className="w-full xl:w-[360px] shrink-0 rounded-2xl border border-stone-200 bg-white p-4 space-y-3 xl:sticky xl:top-18">
              {rightPanel.kind === 'idle' && (
                <div className="space-y-2.5 text-xs text-zinc-600">
                  <div className="flex items-center gap-2 font-bold text-sm text-zinc-900">
                    <Sparkles className="w-4 h-4 text-[#3B5BDB]" />
                    Compatible Alternatives
                  </div>
                  <p className="leading-relaxed">
                    Click <strong>Unavailable?</strong> on any planned section to find minimal-change
                    section swaps, or <strong>Course Unavailable?</strong> to swap an entire course
                    with your <strong>Extra Courses</strong> ({activeRegTt.extras.length}) or{' '}
                    <strong>Friends’ courses</strong>.
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Options appear right here alongside your weekly grid so you never have to scroll.
                  </p>
                </div>
              )}

              {rightPanel.kind === 'section' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#3B5BDB]" />
                      Compatible Alternatives ({rightPanel.unavailableSectionIds.length} unavailable)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setRightPanel({ kind: 'idle' })}
                      aria-label="Close alternatives"
                      className="p-1 rounded hover:bg-stone-100 text-zinc-500 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-zinc-700">{rightPanel.suggestions.message}</p>

                  {rightPanel.suggestions.plans.length === 0 ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        No clash-free section swap exists while keeping registered sections locked.
                        Try <strong>Course Unavailable?</strong> to swap in an Extra or Friend’s
                        course.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
                      {rightPanel.suggestions.plans.map((plan, idx) => (
                        <div
                          key={plan.id}
                          className="rounded-xl border border-stone-200 bg-stone-50/40 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-zinc-900">
                              Option {idx + 1} · {plan.totalChanges}{' '}
                              {plan.totalChanges === 1 ? 'change' : 'changes'}
                            </span>
                            <span className="text-emerald-700 font-medium">
                              Keeps {plan.preservedRegisteredCount} reg
                            </span>
                          </div>
                          <ul className="space-y-1.5 text-xs font-mono-code">
                            {plan.changes.map((ch) => (
                              <li
                                key={`${ch.offeringId}-${ch.fromSectionId}`}
                                className="flex flex-wrap items-center gap-1.5"
                              >
                                <span>
                                  {ch.courseCode}:{' '}
                                  <span className="text-rose-700 line-through">
                                    {ch.fromSectionCode}
                                  </span>{' '}
                                  →{' '}
                                  <span className="text-emerald-700 font-bold">
                                    {ch.toSectionCode}
                                  </span>
                                </span>
                                {ch.toSectionId && (
                                  <FriendPresenceBadge
                                    presence={presence.bySection[ch.toSectionId]}
                                  />
                                )}
                              </li>
                            ))}
                          </ul>
                          <p className="text-[10px] text-zinc-500">{plan.disclaimer}</p>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApplySectionPlan(plan)}
                            className="w-full rounded-lg bg-[#3B5BDB] hover:bg-[#324EC2] text-white text-xs font-semibold py-1.5 cursor-pointer disabled:opacity-50"
                          >
                            Apply Option {idx + 1}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {rightPanel.kind === 'course' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-1.5">
                      <ArrowRightLeft className="w-4 h-4 text-[#3B5BDB]" />
                      Course Swap Options
                    </h3>
                    <button
                      type="button"
                      onClick={() => setRightPanel({ kind: 'idle' })}
                      aria-label="Close course swaps"
                      className="p-1 rounded hover:bg-stone-100 text-zinc-500 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-zinc-700">{rightPanel.result.message}</p>

                  {rightPanel.result.plans.length === 0 ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{rightPanel.result.message}</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
                      {rightPanel.result.plans.map((plan) => (
                        <div
                          key={plan.id}
                          className="rounded-xl border border-stone-200 bg-stone-50/40 p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-mono-code font-bold text-xs text-zinc-900">
                              {plan.replacementCourseCode} ({plan.units}u)
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              {(plan.source === 'extra' || plan.source === 'both') && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                                  Extra #{plan.extraPosition}
                                </span>
                              )}
                              <FriendPresenceBadge
                                presence={presence.byOffering[plan.replacementOfferingId]}
                              />
                            </div>
                          </div>
                          <div className="text-[11px] text-zinc-600">
                            {plan.replacementCourseTitle}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {plan.chosenSections.map((sec) => (
                              <span
                                key={sec.sectionId}
                                className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-mono-code font-semibold"
                              >
                                {sec.sectionCode}
                                <FriendPresenceBadge
                                  presence={presence.bySection[sec.sectionId]}
                                  compact
                                />
                              </span>
                            ))}
                          </div>

                          <p className="text-[10px] text-zinc-500">{plan.disclaimer}</p>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApplyCourseSwap(plan)}
                            className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold py-1.5 cursor-pointer disabled:opacity-50"
                          >
                            Swap to {plan.replacementCourseCode}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </AppShell>
  );
}
