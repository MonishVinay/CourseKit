import type { ClashAnalysis } from '@coursekit/shared';
import { DAY_SHORT_LABELS } from '@coursekit/shared';
import { AlertTriangle, CalendarX2, Info } from 'lucide-react';

export function ClashSummaryPanel({ analysis }: { analysis: ClashAnalysis }) {
  const hasAnyAlert =
    analysis.classClashes.length > 0 ||
    analysis.examClashes.length > 0 ||
    analysis.missingComponentWarnings.length > 0 ||
    analysis.incompleteExamWarnings.length > 0;

  if (!hasAnyAlert) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
        <span>
          No class or exam clashes detected across{' '}
          <strong>{analysis.distinctCourseCount}</strong>{' '}
          {analysis.distinctCourseCount === 1 ? 'course' : 'courses'} ({analysis.totalUnits} units).
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {analysis.classClashes.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-950"
        >
          <div className="flex items-center gap-2 font-semibold text-rose-800 mb-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {analysis.classClashes.length} Class Timing{' '}
              {analysis.classClashes.length === 1 ? 'Clash' : 'Clashes'}
            </span>
          </div>
          <ul className="space-y-1 text-xs text-rose-900">
            {analysis.classClashes.map((c, idx) => (
              <li key={`${c.day}-${c.period}-${idx}`}>
                <strong className="font-mono-code">
                  {DAY_SHORT_LABELS[c.day]} P{c.period}
                </strong>
                :{' '}
                {c.items
                  .map((it) => `${it.courseCode} ${it.sectionCode} (${it.room})`)
                  .join(' vs ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {analysis.examClashes.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-950"
        >
          <div className="flex items-center gap-2 font-semibold text-rose-800 mb-1.5">
            <CalendarX2 className="w-4 h-4 shrink-0" />
            <span>
              {analysis.examClashes.length} Examination{' '}
              {analysis.examClashes.length === 1 ? 'Clash' : 'Clashes'}
            </span>
          </div>
          <ul className="space-y-1 text-xs text-rose-900">
            {analysis.examClashes.map((e, idx) => (
              <li key={`${e.examType}-${e.examDate}-${idx}`}>
                <strong className="capitalize">{e.examType}</strong> on{' '}
                <strong className="font-mono-code">{e.examDate}</strong> ({e.timeWindowLabel}):{' '}
                {e.items.map((it) => it.courseCode).join(' vs ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {analysis.missingComponentWarnings.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <div className="flex items-center gap-2 font-semibold text-amber-800 mb-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Incomplete Course Sections — Please Add All Required Sections</span>
          </div>
          <ul className="space-y-1 text-xs text-amber-900">
            {analysis.missingComponentWarnings.map((w) => (
              <li key={w.offeringId}>
                <strong className="font-mono-code">{w.courseCode}</strong> is missing{' '}
                <strong className="capitalize">{w.missingComponents.join(' & ')}</strong>{' '}
                {w.missingComponents.length === 1 ? 'section' : 'sections'}. Add all sections to
                complete this course.
              </li>
            ))}
          </ul>
        </div>
      )}

      {analysis.incompleteExamWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div className="flex items-center gap-2 font-semibold text-amber-800 mb-1.5">
            <Info className="w-4 h-4 shrink-0" />
            <span>Incomplete Examination Information</span>
          </div>
          <ul className="space-y-1 text-xs text-amber-900">
            {analysis.incompleteExamWarnings.map((w) => (
              <li key={w.offeringId}>
                <strong className="font-mono-code">{w.courseCode}</strong>: {w.reasons.join(' ')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
