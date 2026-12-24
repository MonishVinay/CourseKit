import { AlertCircle, ArrowRight, BookCheck, CalendarRange, ShieldCheck, Users } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAnalytics } from '../context/AnalyticsContext';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, type DevAccountSummary } from '../lib/api';

export function LandingLoginPage() {
  const { student, authConfig, devLogin } = useAuth();
  const { consent, toggleConsent } = useAnalytics();
  const [searchParams] = useSearchParams();
  const [devAccounts, setDevAccounts] = useState<DevAccountSummary[]>([]);
  const [customEmail, setCustomEmail] = useState('');
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(searchParams.get('authError'));

  useEffect(() => {
    if (authConfig?.devAuthEnabled) {
      api
        .getDevAccounts()
        .then((r) => setDevAccounts(r.accounts))
        .catch(() => {});
    }
  }, [authConfig?.devAuthEnabled]);

  if (student) {
    return <Navigate to={student.onboardingCompleted ? '/dashboard' : '/onboarding'} replace />;
  }

  const handleDevLogin = async (email: string) => {
    setError(null);
    setBusyEmail(email);
    try {
      await devLogin(email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign in failed.');
    } finally {
      setBusyEmail(null);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customEmail.trim()) return;
    await handleDevLogin(customEmail.trim());
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-zinc-900 flex flex-col">
      <header className="border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#3B5BDB] text-white flex items-center justify-center font-bold text-sm">
              CK
            </div>
            <span className="font-bold text-lg tracking-tight">Coursekit</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
              BITS Pilani Hyderabad
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500 hidden sm:inline">
              Exclusive to @hyderabad.bits-pilani.ac.in
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-6xl w-full px-4 sm:px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-10 items-start">
        <section className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-[#3B5BDB] text-xs font-semibold">
            2026–27 Semester 2 · Ready for Registration
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-zinc-900 leading-[1.12]">
            Plan your BITS Hyderabad semester without clashes.
          </h1>

          <p className="text-base sm:text-lg text-zinc-600 max-w-2xl leading-relaxed">
            Build independent lecture, tutorial, and lab combinations, verify mid-semester and
            comprehensive exam slots, track manual ERP registrations, and compare timetables with
            trusted classmates.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-2">
            <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-1.5">
              <CalendarRange className="w-5 h-5 text-[#3B5BDB]" />
              <h2 className="font-bold text-sm">Drafts & Clash Guard</h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Test multiple drafts with up to 8 courses, unlimited backup extras, and instant
                class + exam clash detection.
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-1.5">
              <BookCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="font-bold text-sm">Calm Registration Mode</h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Lock confirmed sections and get minimal-disruption alternative suggestions if a
                planned section fills up.
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-1.5">
              <Users className="w-5 h-5 text-violet-600" />
              <h2 className="font-bold text-sm">Privacy-First Social</h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Share with mutual followers, all followers, or no one. Your email, branch, and
                connection lists stay hidden.
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-1.5">
              <ShieldCheck className="w-5 h-5 text-amber-600" />
              <h2 className="font-bold text-sm">Zero ERP Automation</h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Coursekit never touches or automates the college registration portal—you stay in
                full control.
              </p>
            </div>
          </div>
        </section>

        <section className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs space-y-5">
            <div>
              <h2 className="text-xl font-bold text-zinc-900">Sign in to Coursekit</h2>
              <p className="text-sm text-zinc-600 mt-1">
                Verified campus student Google account required (
                <span className="font-mono-code text-xs">fYYYYNNNN@hyderabad.bits-pilani.ac.in</span>
                ).
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {authConfig?.googleEnabled ? (
              <a
                href="/api/auth/google"
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC2] text-white font-semibold text-sm px-4 py-3 transition-colors shadow-xs"
              >
                Continue with BITS Google Account
                <ArrowRight className="w-4 h-4" />
              </a>
            ) : (
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-xs text-stone-700">
                Google OAuth client credentials are not configured in this local environment.{' '}
                {authConfig?.devAuthEnabled
                  ? 'Use the development test accounts below to sign in locally.'
                  : 'Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Google sign-in.'}
              </div>
            )}

            {authConfig?.devAuthEnabled && (
              <div className="pt-4 border-t border-stone-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                    Development Test Mode
                  </span>
                  <span className="text-[11px] text-zinc-500">Disabled in production</span>
                </div>

                <div className="space-y-1.5">
                  {devAccounts.map((acc) => (
                    <button
                      key={acc.username}
                      type="button"
                      disabled={busyEmail !== null}
                      onClick={() => handleDevLogin(acc.email)}
                      className="w-full flex items-center justify-between rounded-xl border border-stone-200 hover:border-[#3B5BDB] hover:bg-indigo-50/40 px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-code font-bold text-xs text-[#3B5BDB]">
                            {acc.username}
                          </span>
                          <span className="text-xs text-zinc-700">
                            {acc.onboarding_completed
                              ? `${acc.effective_programme_code ?? ''} · Sem ${acc.current_semester ?? ''}`
                              : 'New (Onboarding pending)'}
                          </span>
                        </div>
                        <div className="font-mono-code text-[11px] text-zinc-500">{acc.email}</div>
                      </div>
                      <span className="text-xs font-semibold text-[#3B5BDB]">
                        {busyEmail === acc.email ? 'Signing in...' : 'Sign in →'}
                      </span>
                    </button>
                  ))}
                </div>

                <form onSubmit={handleCustomSubmit} className="pt-2 space-y-2">
                  <label className="block text-xs font-medium text-zinc-700">
                    Or test any campus email format:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={customEmail}
                      onChange={(e) => setCustomEmail(e.target.value)}
                      placeholder="f20250999@hyderabad.bits-pilani.ac.in"
                      className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-mono-code focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                    />
                    <button
                      type="submit"
                      disabled={busyEmail !== null}
                      className="rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 text-white text-xs font-semibold px-3 py-1.5 cursor-pointer disabled:opacity-60"
                    >
                      Test Login
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-white/80">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span>
            Privacy-first anonymous page metrics only (no emails, BITS IDs, or timetable data).
          </span>
          <button
            type="button"
            data-testid="analytics-consent-toggle"
            onClick={toggleConsent}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            Analytics: {consent === 'granted' ? 'Enabled (Opt out)' : 'Disabled (Enable)'}
          </button>
        </div>
      </footer>
    </div>
  );
}
