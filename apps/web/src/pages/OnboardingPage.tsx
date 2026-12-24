import { SEMESTER_LABELS, type DegreeType, type SemesterLabel } from '@coursekit/shared';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCatalogue } from '../context/CatalogueContext';
import { api, ApiError } from '../lib/api';

export function OnboardingPage() {
  const { student, setStudent } = useAuth();
  const { programmes } = useCatalogue();
  const navigate = useNavigate();

  const [degreeType, setDegreeType] = useState<DegreeType>(student?.degreeType ?? 'single');
  const [primaryBranch, setPrimaryBranch] = useState<string>(student?.primaryBranchCode ?? 'A7');
  const [secondaryBranch, setSecondaryBranch] = useState<string>(
    student?.secondaryBranchCode ?? 'A7',
  );
  const [currentSemester, setCurrentSemester] = useState<SemesterLabel>(
    (student?.currentSemester as SemesterLabel) ?? '2-2',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  if (!student) {
    return <Navigate to="/login" replace />;
  }

  const handleDegreeChange = (next: DegreeType) => {
    setDegreeType(next);
    if (next === 'single') {
      if (!singleProgrammes.some((p) => p.code === primaryBranch)) {
        setPrimaryBranch('A7');
      }
    } else {
      if (!mscProgrammes.some((p) => p.code === primaryBranch)) {
        setPrimaryBranch(mscProgrammes[0]?.code ?? 'B3');
      }
      if (!beProgrammes.some((p) => p.code === secondaryBranch)) {
        setSecondaryBranch('A7');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await api.completeOnboarding({
        degreeType,
        primaryBranchCode: primaryBranch,
        secondaryBranchCode: degreeType === 'dual' ? secondaryBranch : null,
        currentSemester,
      });
      setStudent(res.student);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save academic profile.');
    } finally {
      setSaving(false);
    }
  };

  const primaryOptions = degreeType === 'single' ? singleProgrammes : mscProgrammes;
  const selectedPrimary = primaryOptions.find((p) => p.code === primaryBranch);

  return (
    <div className="min-h-screen bg-[#FAF9F6] py-10 px-4">
      <div className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 shadow-xs space-y-6">
        <div>
          <span className="font-mono-code text-xs font-semibold px-2.5 py-1 rounded-md bg-indigo-50 text-[#3B5BDB] border border-indigo-200">
            {student.username} · Batch {student.admissionBatch}
          </span>
          <h1 className="text-2xl font-extrabold text-zinc-900 mt-3">
            Set up your academic profile
          </h1>
          <p className="text-sm text-zinc-600 mt-1">
            Used strictly to recommend mandatory courses (CDCs). Your branch and semester stay
            private and are never shown to other students.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-zinc-800">Degree pathway</label>
            <div className="grid sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'single', label: 'Single Degree', desc: 'B.E. / B.Pharm / M.Sc.' },
                  { id: 'dual', label: 'Dual Degree', desc: 'M.Sc. + allocated B.E.' },
                  {
                    id: 'awaiting_dual',
                    label: 'Awaiting 2nd Degree',
                    desc: '1st-year M.Sc. dualite',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleDegreeChange(opt.id)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    degreeType === opt.id
                      ? 'border-[#3B5BDB] bg-indigo-50/70'
                      : 'border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  <div className="font-semibold text-sm text-zinc-900">{opt.label}</div>
                  <div className="text-[11px] text-zinc-600 mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="primary-branch" className="block text-sm font-semibold text-zinc-800">
              {degreeType === 'single' ? 'Branch / Programme' : 'Primary M.Sc. Branch'}
            </label>
            <select
              id="primary-branch"
              value={primaryBranch}
              onChange={(e) => setPrimaryBranch(e.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {primaryOptions.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} — {p.name} {!p.isVerified ? '(Name unverified)' : ''}
                </option>
              ))}
            </select>
            {selectedPrimary && !selectedPrimary.isVerified && (
              <p className="text-xs text-amber-800 flex items-center gap-1.5 mt-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Programme title for {selectedPrimary.code} is unverified in the reference dataset.
              </p>
            )}
          </div>

          {degreeType === 'dual' && (
            <div className="space-y-1.5">
              <label
                htmlFor="secondary-branch"
                className="block text-sm font-semibold text-zinc-800"
              >
                Allocated Second Degree (B.E.)
              </label>
              <select
                id="secondary-branch"
                value={secondaryBranch}
                onChange={(e) => setSecondaryBranch(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              >
                {beProgrammes.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} — {p.name} {!p.isVerified ? '(Name unverified)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="current-sem" className="block text-sm font-semibold text-zinc-800">
              Current Semester
            </label>
            <select
              id="current-sem"
              value={currentSemester}
              onChange={(e) => setCurrentSemester(e.target.value as SemesterLabel)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
            >
              {SEMESTER_LABELS.map((sem) => (
                <option key={sem} value={sem}>
                  Semester {sem}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC2] text-white font-semibold text-sm px-4 py-3 transition-colors cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'Saving profile...' : 'Save & Enter Coursekit'}
          </button>
        </form>
      </div>
    </div>
  );
}
