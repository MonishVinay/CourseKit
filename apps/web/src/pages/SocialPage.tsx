import type {
  ClashAnalysis,
  RelationshipState,
  StudentSocialSummary,
  TimetableDetail,
} from '@coursekit/shared';
import { Eye, Lock, Search, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { ClashSummaryPanel } from '../components/ClashSummaryPanel';
import { TimetableGrid } from '../components/TimetableGrid';
import { useCatalogue } from '../context/CatalogueContext';
import { api, ApiError } from '../lib/api';

function RelationshipBadge({ rel }: { rel: RelationshipState }) {
  if (rel === 'mutual') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">
        <Users className="w-3 h-3" /> Mutual follow
      </span>
    );
  }
  if (rel === 'following') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200">
        <UserCheck className="w-3 h-3" /> Following (1-way)
      </span>
    );
  }
  if (rel === 'followed_by') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
        Follows you (1-way)
      </span>
    );
  }
  return (
    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-100 text-zinc-600 border border-stone-200">
      Not following
    </span>
  );
}

export function SocialPage() {
  const { semester, byOfferingId } = useCatalogue();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StudentSocialSummary[]>([]);
  const [myStats, setMyStats] = useState<{
    followersCount: number;
    followingCount: number;
    following: StudentSocialSummary[];
  } | null>(null);
  const [myMainTt, setMyMainTt] = useState<TimetableDetail | null>(null);

  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [sharedData, setSharedData] = useState<{
    student: StudentSocialSummary;
    shareDrafts: boolean;
    timetables: { timetable: TimetableDetail; analysis: ClashAnalysis }[];
  } | null>(null);
  const [sharedIdx, setSharedIdx] = useState(0);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const [loadingShared, setLoadingShared] = useState(false);

  const refreshSocial = useCallback(async () => {
    const [meRes, searchRes, myTts] = await Promise.all([
      api.getSocialMe(),
      api.searchStudents(query),
      api.listTimetables(),
    ]);
    setMyStats(meRes);
    setResults(searchRes.results);
    const main = myTts.timetables.find((t) => t.isMain) ?? myTts.timetables[0];
    if (main) {
      const det = await api.getTimetable(main.id);
      setMyMainTt(det.timetable);
    }
  }, [query]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [meRes, searchRes, myTts] = await Promise.all([
        api.getSocialMe(),
        api.searchStudents(query),
        api.listTimetables(),
      ]);
      if (!active) return;
      setMyStats(meRes);
      setResults(searchRes.results);
      const main = myTts.timetables.find((t) => t.isMain) ?? myTts.timetables[0];
      if (main) {
        const det = await api.getTimetable(main.id);
        if (active) setMyMainTt(det.timetable);
      }
    })();
    return () => {
      active = false;
    };
  }, [query]);

  const handleFollowToggle = async (person: StudentSocialSummary) => {
    const isCurrentlyFollowing =
      person.relationship === 'following' || person.relationship === 'mutual';
    if (isCurrentlyFollowing) {
      await api.unfollowStudent(person.username);
    } else {
      await api.followStudent(person.username);
    }
    await refreshSocial();
    if (selectedUser === person.username) {
      await handleViewTimetable(person.username);
    }
  };

  const handleViewTimetable = async (username: string) => {
    setSelectedUser(username);
    setSharedError(null);
    setSharedData(null);
    setSharedIdx(0);
    setLoadingShared(true);
    try {
      const res = await api.getSharedTimetables(username);
      setSharedData(res);
    } catch (err) {
      setSharedError(
        err instanceof ApiError ? err.message : 'Unable to view this student’s timetable.',
      );
    } finally {
      setLoadingShared(false);
    }
  };

  const currentShared = sharedData?.timetables[sharedIdx] ?? null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-zinc-900">Campus Social & Shared Plans</h1>
            <p className="text-sm text-zinc-600 mt-0.5">
              Search classmates by full name, username, or 4-digit ID, compare common courses, and
              respect privacy settings. Connection lists are always kept private.
            </p>
          </div>
          {myStats && (
            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="px-3 py-1.5 rounded-xl bg-white border border-stone-200">
                Followers: <strong>{myStats.followersCount}</strong>
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-white border border-stone-200">
                Following: <strong>{myStats.followingCount}</strong>
              </span>
            </div>
          )}
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Student Search & Connections */}
          <section className="lg:col-span-5 min-w-0 space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, username, or ID (e.g. Aarav, 4-9101, 9101)..."
                  className="w-full rounded-xl border border-stone-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                />
              </div>

              <div className="max-h-[460px] overflow-y-auto divide-y divide-stone-100">
                {results.map((person) => {
                  const isFollowing =
                    person.relationship === 'following' || person.relationship === 'mutual';
                  return (
                    <div
                      key={person.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {person.displayName && (
                            <span className="font-semibold text-sm text-zinc-900 break-words">
                              {person.displayName}
                            </span>
                          )}
                          <span className="font-mono-code font-bold text-xs px-1.5 py-0.5 rounded bg-stone-100 text-zinc-700 border border-stone-200">
                            {person.username}
                          </span>
                          <RelationshipBadge rel={person.relationship} />
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-1">
                          {person.followersCount} followers · {person.followingCount} following
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`view-${person.username}`}
                          onClick={() => void handleViewTimetable(person.username)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleFollowToggle(person)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                            isFollowing
                              ? 'border border-stone-300 text-zinc-700 hover:bg-rose-50 hover:text-rose-700'
                              : 'bg-[#3B5BDB] hover:bg-[#324EC2] text-white'
                          }`}
                        >
                          {isFollowing ? (
                            <>
                              <UserMinus className="w-3.5 h-3.5" /> Unfollow
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" /> Follow
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {results.length === 0 && (
                  <p className="py-6 text-center text-xs text-zinc-500">
                    No matching students found.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Shared Timetable Panel */}
          <section className="lg:col-span-7 min-w-0 space-y-4">
            {!selectedUser && (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-zinc-500">
                Select a classmate and click <strong>View</strong> to inspect their shared timetable
                and highlight common courses & matching sections.
              </div>
            )}

            {loadingShared && (
              <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-zinc-500">
                Checking permissions & loading timetable...
              </div>
            )}

            {sharedError && (
              <div
                role="alert"
                className="rounded-2xl border border-amber-300 bg-amber-50 p-6 flex items-start gap-3 text-sm text-amber-950"
              >
                <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Access Restricted for {selectedUser}</div>
                  <p className="text-xs mt-1">{sharedError}</p>
                </div>
              </div>
            )}

            {sharedData && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {sharedData.student.displayName && (
                        <span className="font-bold text-base text-zinc-900 break-words">
                          {sharedData.student.displayName}
                        </span>
                      )}
                      <span className="font-mono-code font-bold text-xs px-2 py-0.5 rounded bg-stone-100 text-zinc-700 border border-stone-200">
                        {sharedData.student.username}
                      </span>
                      <RelationshipBadge rel={sharedData.student.relationship} />
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {sharedData.shareDrafts
                        ? 'Sharing main timetable and drafts'
                        : 'Sharing main timetable only'}
                    </p>
                  </div>

                  {sharedData.timetables.length > 1 && (
                    <select
                      value={sharedIdx}
                      onChange={(e) => setSharedIdx(Number(e.target.value))}
                      className="w-full sm:w-auto max-w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold"
                    >
                      {sharedData.timetables.map((entry, idx) => (
                        <option key={entry.timetable.id} value={idx}>
                          {entry.timetable.name} {entry.timetable.isMain ? '(Main)' : '(Draft)'}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {currentShared && semester ? (
                  <>
                    <ClashSummaryPanel analysis={currentShared.analysis} />
                    <TimetableGrid
                      periods={semester.periods}
                      selections={currentShared.timetable.selections}
                      byOfferingId={byOfferingId}
                      analysis={currentShared.analysis}
                      viewerSelections={myMainTt?.selections}
                      readOnly
                    />
                  </>
                ) : (
                  <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-zinc-500">
                    {sharedData.student.username} hasn&apos;t populated a shared timetable yet.
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
