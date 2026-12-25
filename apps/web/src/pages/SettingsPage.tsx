import {
  SEMESTER_LABELS,
  type DegreeType,
  type SectionPresenceResponse,
  type SemesterLabel,
  type TimetableVisibility,
} from '@coursekit/shared';
import { BarChart3, CheckCircle2, Lock, Monitor, Moon, Save, Sun, UserCog, Users } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { useAnalytics } from '../context/AnalyticsContext';
import { useAuth } from '../context/AuthContext';
import { useCatalogue } from '../context/CatalogueContext';
import { useTheme, type ThemePreference } from '../context/ThemeContext';
import { api, ApiError } from '../lib/api';

export function SettingsPage() {
  const { student, setStudent } = useAuth();
  const { programmes } = useCatalogue();
  const { theme, setTheme } = useTheme();
  const { consent, isProductionDomain, setConsent } = useAnalytics();

  const [degreeType, setDegreeType] = useState<DegreeType>(student?.degreeType ?? 'single');
  const [primaryBranch, setPrimaryBranch] = useState(student?.primaryBranchCode ?? 'A7');
  const [secondaryBranch, setSecondaryBranch] = useState(student?.secondaryBranchCode ?? 'A7');
  const [currentSemester, setCurrentSemester] = useState<SemesterLabel>(
    (student?.currentSemester as SemesterLabel) ?? '2-2',
  );

  const [visibility, setVisibility] = useState<TimetableVisibility>(
    student?.timetableVisibility ?? 'followers',
  );
  const [shareDrafts, setShareDrafts] = useState<boolean>(student?.shareDrafts ?? false);

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  const singleProgrammes = useMemo(
    () => programmes.filter((p) => p.degreeKind === 'single'),
    [programmes],
  );
  const mscProgrammes = useMemo(
    () => singleProgrammes.filter((p) => p.code.startsWith('B')),
    [singleProgrammes],
  );
  const beProgrammes = useMemo(
    () => singleProgrammes.filter((p) => p.code.startsWith('A')),
    [singleProgrammes],
  );

  const handleDegreeChange = (next: DegreeType) => {
    setDegreeType(next);
    if (next !== 'single' && !mscProgrammes.some((p) => p.code === primaryBranch)) {
      setPrimaryBranch(mscProgrammes[0]?.code ?? 'B3');
    }
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    try {
      const res = await api.updateSettings({
        degreeType,
        primaryBranchCode: primaryBranch,
        secondaryBranchCode: degreeType === 'dual' ? secondaryBranch : null,
        currentSemester,
        timetableVisibility: visibility,
        shareDrafts,
      });
      setStudent(res.student);
      setSavedMsg('Academic profile and privacy settings saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <form onSubmit={handleSaveAll} className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-zinc-900">Profile & Privacy Settings</h1>
          <p className="text-sm text-zinc-600 mt-0.5">
            Account <span className="font-mono-code font-semibold">{student?.username}</span> ·{' '}
            <span className="font-mono-code">{student?.email}</span> (kept strictly private)
          </p>
        </div>

        {savedMsg && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{savedMsg}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            {error}
          </div>
        )}

        {/* Academic Profile */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
          <h2 className="font-bold text-base text-zinc-900 flex items-center gap-2">
            <UserCog className="w-4 h-4 text-[#3B5BDB]" />
            Academic Profile
          </h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">Degree Type</label>
              <select
                value={degreeType}
                onChange={(e) => handleDegreeChange(e.target.value as DegreeType)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                <option value="single">Single Degree</option>
                <option value="dual">Dual Degree (Allocated)</option>
                <option value="awaiting_dual">Awaiting Second-Degree Allocation</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">
                Current Semester
              </label>
              <select
                value={currentSemester}
                onChange={(e) => setCurrentSemester(e.target.value as SemesterLabel)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                {SEMESTER_LABELS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">
                {degreeType === 'single' ? 'Branch' : 'Primary M.Sc. Branch'}
              </label>
              <select
                value={primaryBranch}
                onChange={(e) => setPrimaryBranch(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                {(degreeType === 'single' ? singleProgrammes : mscProgrammes).map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            {degreeType === 'dual' && (
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Secondary B.E. Branch
                </label>
                <select
                  value={secondaryBranch}
                  onChange={(e) => setSecondaryBranch(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  {beProgrammes.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </section>

        {/* Privacy Preferences */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
          <h2 className="font-bold text-base text-zinc-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-violet-600" />
            Timetable Privacy
          </h2>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-zinc-700">
              Who can view my timetables
            </label>
            <div className="grid sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    value: 'followers',
                    label: 'Followers',
                    desc: 'Default. Anyone who follows you can view.',
                  },
                  {
                    value: 'mutuals',
                    label: 'Mutual followers only',
                    desc: 'Both students follow each other.',
                  },
                  {
                    value: 'nobody',
                    label: 'No one',
                    desc: 'Completely private. No one else can view.',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setVisibility(opt.value)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    visibility === opt.value
                      ? 'border-[#3B5BDB] bg-indigo-50/70'
                      : 'border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  <div className="text-sm font-semibold text-zinc-900">{opt.label}</div>
                  <div className="text-[11px] text-zinc-600 mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-stone-200 p-3.5 cursor-pointer hover:bg-stone-50">
            <input
              type="checkbox"
              checked={shareDrafts}
              onChange={(e) => setShareDrafts(e.target.checked)}
              className="mt-0.5 accent-[#3B5BDB]"
            />
            <div>
              <div className="text-sm font-semibold text-zinc-900">
                Also share my timetable drafts
              </div>
              <div className="text-xs text-zinc-600">
                When unchecked (default), authorized viewers only see your Main semester timetable.
              </div>
            </div>
          </label>

          <div className="rounded-xl bg-violet-50/70 border border-violet-200 p-3 text-xs text-violet-950 flex items-start gap-2.5">
            <Users className="w-4 h-4 text-violet-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                Section Friend Visibility ({Object.keys(presence.bySection).length} shared friend
                sections visible to you)
              </div>
              <p className="text-[11px] text-violet-900 mt-0.5">
                Only classmates authorized by your timetable privacy above can see your count and
                5-letter name/username hint in course sections.
              </p>
            </div>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC2] text-white text-sm font-semibold px-5 py-2.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      <section className="max-w-3xl mt-6 rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Moon className="w-4 h-4 text-[#3B5BDB]" />
          <h2 className="font-bold text-base text-zinc-900">Appearance</h2>
        </div>
        <p className="text-xs text-zinc-600">
          Choose light mode, dark mode, or automatically match your device setting. Saved locally on
          this browser.
        </p>
        <div className="grid sm:grid-cols-3 gap-2">
          {(
            [
              { value: 'light', label: 'Light', icon: Sun, desc: 'Warm paper & crisp contrast' },
              { value: 'dark', label: 'Dark', icon: Moon, desc: 'Low-glare dark workspace' },
              { value: 'system', label: 'System', icon: Monitor, desc: 'Follow OS preference' },
            ] as { value: ThemePreference; label: string; icon: typeof Sun; desc: string }[]
          ).map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTheme(opt.value)}
                className={`rounded-xl border p-3 text-left cursor-pointer transition-colors ${
                  active
                    ? 'border-[#3B5BDB] bg-indigo-50/70'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
                  <Icon className="w-4 h-4 text-[#3B5BDB]" />
                  {opt.label}
                </div>
                <div className="text-[11px] text-zinc-600 mt-0.5">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="max-w-3xl mt-6 rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#3B5BDB]" />
          <h2 className="font-bold text-base text-zinc-900">Anonymous Analytics Consent</h2>
        </div>
        <p className="text-xs text-zinc-600">
          Coursekit only collects anonymized page-visit counts on{' '}
          <span className="font-mono-code">coursekit-bphc.onrender.com</span> with ad
          personalization and Google Signals disabled. Emails, BITS IDs, query parameters, and
          timetables are never sent.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3.5">
          <div>
            <div className="text-sm font-semibold text-zinc-900">
              Page Analytics ({consent === 'granted' ? 'Enabled' : 'Opted out'})
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {isProductionDomain
                ? 'Active on this production domain.'
                : 'Inactive outside https://coursekit-bphc.onrender.com.'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="settings-analytics-enable"
              onClick={() => setConsent('granted')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                consent === 'granted'
                  ? 'border-[#3B5BDB] bg-indigo-50 text-[#3B5BDB]'
                  : 'border-stone-200 text-zinc-700 hover:bg-stone-50'
              }`}
            >
              Enable
            </button>
            <button
              type="button"
              data-testid="settings-analytics-disable"
              onClick={() => setConsent('denied')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                consent === 'denied'
                  ? 'border-rose-400 bg-rose-50 text-rose-800'
                  : 'border-stone-200 text-zinc-700 hover:bg-stone-50'
              }`}
            >
              Opt Out
            </button>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
