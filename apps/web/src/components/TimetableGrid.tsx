import {
  DAYS,
  DAY_LABELS,
  DAY_SHORT_LABELS,
  type CatalogueCourse,
  type CatalogueSection,
  type ClashAnalysis,
  type DayCode,
  type FriendPresenceCount,
  type PeriodDef,
  type SectionClashPreview,
  type TimetableSelectionItem,
} from '@coursekit/shared';
import { AlertTriangle, CheckCircle2, Clock, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildCourseColorMap } from '../lib/colors';
import { FriendPresenceBadge } from './FriendPresenceBadge';

interface GridSlotEntry {
  selection: TimetableSelectionItem;
  course: CatalogueCourse;
  section: CatalogueSection;
  room: string;
}

export interface PreviewGridSection {
  course: CatalogueCourse;
  section: CatalogueSection;
  preview: SectionClashPreview;
}

interface TimetableGridProps {
  periods: PeriodDef[];
  selections: TimetableSelectionItem[];
  byOfferingId: Map<number, CatalogueCourse>;
  analysis: ClashAnalysis;
  onRemoveSection?: (sectionId: number, offeringId: number) => void;
  /** For Social Shared View: compare against viewer's own selections */
  viewerSelections?: TimetableSelectionItem[];
  /** Vertical = Days as columns (default); Horizontal = Days as rows (Chrono-style toggle) */
  orientation?: 'vertical' | 'horizontal';
  /** Ghost preview of an unselected section hovered in the picker */
  previewSection?: PreviewGridSection | null;
  /** Optional authorized friend presence per section */
  presenceBySection?: Record<number, FriendPresenceCount>;
  readOnly?: boolean;
}

export function TimetableGrid({
  periods,
  selections,
  byOfferingId,
  analysis,
  onRemoveSection,
  viewerSelections,
  orientation = 'vertical',
  previewSection = null,
  presenceBySection,
  readOnly = false,
}: TimetableGridProps) {
  const [selectedDay, setSelectedDay] = useState<DayCode>('mon');

  const colorMap = useMemo(
    () => buildCourseColorMap(selections.map((s) => s.offeringId)),
    [selections],
  );

  const clashKeys = useMemo(() => {
    const s = new Set<string>();
    for (const c of analysis.classClashes) {
      s.add(`${c.day}:${c.period}`);
    }
    return s;
  }, [analysis.classClashes]);

  const viewerOfferingSet = useMemo(
    () => new Set((viewerSelections ?? []).map((v) => v.offeringId)),
    [viewerSelections],
  );
  const viewerSectionSet = useMemo(
    () => new Set((viewerSelections ?? []).map((v) => v.sectionId)),
    [viewerSelections],
  );

  // Map day:period -> list of entries
  const cellMap = useMemo(() => {
    const map = new Map<string, GridSlotEntry[]>();
    for (const sel of selections) {
      const course = byOfferingId.get(sel.offeringId);
      if (!course) continue;
      const section = course.sections.find((s) => s.id === sel.sectionId);
      if (!section) continue;

      for (const m of section.meetings) {
        const key = `${m.day}:${m.period}`;
        const list = map.get(key) ?? [];
        list.push({ selection: sel, course, section, room: m.room });
        map.set(key, list);
      }
    }
    return map;
  }, [selections, byOfferingId]);

  const previewMap = useMemo(() => {
    const map = new Map<string, { room: string; hasSlotClash: boolean }>();
    if (!previewSection) return map;
    for (const m of previewSection.section.meetings) {
      const hasSlotClash = previewSection.preview.classClashes.some(
        (c) => c.day === m.day && c.period === m.period,
      );
      map.set(`${m.day}:${m.period}`, { room: m.room, hasSlotClash });
    }
    return map;
  }, [previewSection]);

  const periodRange = useMemo(() => {
    let maxP = 10;
    for (const sel of selections) {
      const c = byOfferingId.get(sel.offeringId);
      const s = c?.sections.find((x) => x.id === sel.sectionId);
      for (const m of s?.meetings ?? []) {
        if (m.period > maxP) maxP = m.period;
      }
    }
    if (previewSection) {
      for (const m of previewSection.section.meetings) {
        if (m.period > maxP) maxP = m.period;
      }
    }
    return periods.filter((p) => p.number <= maxP);
  }, [periods, selections, byOfferingId, previewSection]);

  const renderMatchBadge = (entry: GridSlotEntry) => {
    if (!viewerSelections) return null;
    if (viewerSectionSet.has(entry.section.id)) {
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
          <Users className="w-2.5 h-2.5" />
          Same section
        </span>
      );
    }
    if (viewerOfferingSet.has(entry.course.offeringId)) {
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-600 text-white">
          Common course
        </span>
      );
    }
    return null;
  };

  const renderDesktopCellContent = (day: DayCode, periodNum: number) => {
    const key = `${day}:${periodNum}`;
    const entries = cellMap.get(key) ?? [];
    const previewHit = previewMap.get(key);
    const isClash = clashKeys.has(key) || Boolean(previewHit?.hasSlotClash);

    return (
      <div className="space-y-1">
        {entries.map((entry) => {
          const theme = colorMap.get(entry.course.offeringId);
          const isReg = entry.selection.isRegistered;
          return (
            <div
              key={entry.section.id}
              className={`group relative rounded-lg border px-2 py-1.5 text-left transition-all ${
                isClash
                  ? 'border-rose-500 bg-rose-100/90 text-rose-950'
                  : isReg
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950 shadow-2xs'
                    : `${theme?.bg ?? 'bg-stone-100'} ${theme?.border ?? 'border-stone-300'} ${theme?.text ?? 'text-zinc-900'} border-dashed`
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono-code text-[11px] font-bold truncate">
                  {entry.course.code}
                </span>
                <span className="font-mono-code text-[10px] font-semibold px-1 rounded bg-white/85 border border-black/10 shrink-0">
                  {entry.section.sectionCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 mt-0.5 text-[10px] opacity-85">
                <span className="font-mono-code truncate">{entry.room}</span>
                {isReg ? (
                  <span className="font-semibold text-emerald-700 flex items-center gap-0.5 shrink-0">
                    <CheckCircle2 className="w-2.5 h-2.5" /> Reg
                  </span>
                ) : (
                  <span className="text-[9px] uppercase tracking-wide opacity-70 shrink-0">
                    Plan
                  </span>
                )}
              </div>
              {renderMatchBadge(entry) && <div className="mt-1">{renderMatchBadge(entry)}</div>}
              {presenceBySection?.[entry.section.id] && (
                <div className="mt-1">
                  <FriendPresenceBadge presence={presenceBySection[entry.section.id]} compact />
                </div>
              )}
              {!readOnly && onRemoveSection && (
                <button
                  type="button"
                  title={`Remove ${entry.course.code} ${entry.section.sectionCode}`}
                  onClick={() => onRemoveSection(entry.section.id, entry.course.offeringId)}
                  className="hidden group-hover:flex absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-zinc-800 dark:bg-zinc-700 border border-transparent dark:border-zinc-500 text-white text-[10px] items-center justify-center hover:bg-rose-600 cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}

        {previewHit && previewSection && (
          <div
            className={`rounded-lg border-2 border-dashed px-2 py-1.5 text-left animate-pulse ${
              previewHit.hasSlotClash || previewSection.preview.examClashes.length > 0
                ? 'border-rose-500 bg-rose-100/90 text-rose-950'
                : 'border-[#3B5BDB] bg-indigo-100/80 text-indigo-950'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono-code text-[11px] font-bold truncate">
                {previewSection.course.code}
              </span>
              <span className="font-mono-code text-[10px] font-bold px-1 rounded bg-white/90">
                {previewSection.section.sectionCode}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 mt-0.5 text-[10px]">
              <span className="font-mono-code truncate">{previewHit.room}</span>
              <span className="font-bold uppercase text-[9px]">
                {previewHit.hasSlotClash
                  ? 'Class Clash'
                  : previewSection.preview.examClashes.length > 0
                    ? 'Exam Clash'
                    : 'Preview'}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-w-0 max-w-full">
      {/* Mobile Day-by-Day Agenda View */}
      <div className="md:hidden space-y-3">
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Weekday agenda">
          {DAYS.map((day) => {
            const count = periodRange.reduce(
              (acc, p) => acc + (cellMap.get(`${day}:${p.number}`)?.length ?? 0),
              0,
            );
            return (
              <button
                key={day}
                type="button"
                role="tab"
                aria-selected={selectedDay === day}
                onClick={() => setSelectedDay(day)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                  selectedDay === day
                    ? 'bg-[#3B5BDB] text-white border-[#3B5BDB]'
                    : 'bg-white text-zinc-700 border-stone-200 hover:bg-stone-50'
                }`}
              >
                {DAY_SHORT_LABELS[day]} {count > 0 ? `(${count})` : ''}
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          {periodRange.map((p) => {
            const entries = cellMap.get(`${selectedDay}:${p.number}`) ?? [];
            if (entries.length === 0) return null;
            const isClash = entries.length > 1;
            return (
              <div
                key={p.number}
                className={`rounded-xl border p-3 bg-white ${
                  isClash ? 'border-rose-400 bg-rose-50/60' : 'border-stone-200'
                }`}
              >
                <div className="flex items-center justify-between text-xs text-zinc-500 mb-2">
                  <span className="font-mono-code font-semibold flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />P{p.number} · {p.start}–{p.end}
                  </span>
                  {isClash && (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" /> Clash
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {entries.map((entry) => {
                    const theme = colorMap.get(entry.course.offeringId);
                    return (
                      <div
                        key={entry.section.id}
                        className={`rounded-lg border p-2.5 ${
                          entry.selection.isRegistered
                            ? 'border-emerald-500 bg-emerald-50/70'
                            : `${theme?.bg ?? 'bg-stone-50'} ${theme?.border ?? 'border-stone-300'} border-dashed`
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono-code font-bold text-sm text-zinc-900">
                                {entry.course.code}
                              </span>
                              <span className="font-mono-code text-xs px-1.5 py-0.5 rounded bg-white/80 border border-stone-200 font-semibold">
                                {entry.section.sectionCode}
                              </span>
                              {entry.selection.isRegistered ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                                  <CheckCircle2 className="w-3 h-3" /> Registered
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-white/80 text-zinc-600 border border-stone-200">
                                  Planned
                                </span>
                              )}
                              {renderMatchBadge(entry)}
                              <FriendPresenceBadge
                                presence={presenceBySection?.[entry.section.id]}
                                compact
                              />
                            </div>
                            <p className="text-xs text-zinc-700 mt-1">{entry.course.title}</p>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              Room <span className="font-mono-code font-medium">{entry.room}</span>
                              {entry.section.instructors.length > 0 &&
                                ` · ${entry.section.instructors.join(', ')}`}
                            </p>
                          </div>
                          {!readOnly && onRemoveSection && (
                            <button
                              type="button"
                              onClick={() =>
                                onRemoveSection(entry.section.id, entry.course.offeringId)
                              }
                              className="text-xs text-rose-600 hover:underline shrink-0 cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {periodRange.every(
            (p) => (cellMap.get(`${selectedDay}:${p.number}`)?.length ?? 0) === 0,
          ) && (
            <div className="rounded-xl border border-dashed border-stone-300 bg-white py-10 text-center text-sm text-zinc-500">
              No classes scheduled on {DAY_LABELS[selectedDay]}.
            </div>
          )}
        </div>
      </div>

      {/* Desktop Weekly Grid */}
      {orientation === 'vertical' ? (
        <div className="hidden md:block overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-2xs">
          <table className="w-full border-collapse table-fixed min-w-[780px]">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200">
                <th className="w-24 px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-r border-stone-200">
                  Hour
                </th>
                {DAYS.map((day) => (
                  <th
                    key={day}
                    className="px-2 py-2.5 text-center text-xs font-bold text-zinc-800 border-r last:border-r-0 border-stone-200"
                  >
                    {DAY_SHORT_LABELS[day]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periodRange.map((p) => (
                <tr key={p.number} className="border-b last:border-b-0 border-stone-200">
                  <td className="px-2 py-2 align-top border-r border-stone-200 bg-stone-50/50">
                    <div className="font-mono-code text-xs font-bold text-zinc-700">
                      P{p.number}
                    </div>
                    <div className="font-mono-code text-[10px] text-zinc-500">
                      {p.start}–{p.end}
                    </div>
                  </td>
                  {DAYS.map((day) => {
                    const key = `${day}:${p.number}`;
                    const previewHit = previewMap.get(key);
                    const isClash = clashKeys.has(key) || Boolean(previewHit?.hasSlotClash);
                    return (
                      <td
                        key={key}
                        className={`p-1 align-top border-r last:border-r-0 border-stone-200 h-[58px] ${
                          isClash ? 'bg-rose-50/70' : ''
                        }`}
                      >
                        {renderDesktopCellContent(day, p.number)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Horizontal orientation (Days as rows, Hours/Periods as columns) */
        <div className="hidden md:block overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-2xs">
          <table className="w-full border-collapse table-fixed min-w-[980px]">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200">
                <th className="w-16 px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-r border-stone-200">
                  Day
                </th>
                {periodRange.map((p) => (
                  <th
                    key={p.number}
                    className="px-1.5 py-2 text-center border-r last:border-r-0 border-stone-200"
                  >
                    <div className="font-mono-code text-[11px] font-bold text-zinc-800">
                      P{p.number}
                    </div>
                    <div className="font-mono-code text-[9px] text-zinc-500">{p.start}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day) => (
                <tr key={day} className="border-b last:border-b-0 border-stone-200">
                  <td className="px-2 py-2.5 align-middle border-r border-stone-200 bg-stone-50/50 text-xs font-bold text-zinc-800">
                    {DAY_SHORT_LABELS[day]}
                  </td>
                  {periodRange.map((p) => {
                    const key = `${day}:${p.number}`;
                    const previewHit = previewMap.get(key);
                    const isClash = clashKeys.has(key) || Boolean(previewHit?.hasSlotClash);
                    return (
                      <td
                        key={key}
                        className={`p-1 align-top border-r last:border-r-0 border-stone-200 h-[76px] ${
                          isClash ? 'bg-rose-50/70' : ''
                        }`}
                      >
                        {renderDesktopCellContent(day, p.number)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
