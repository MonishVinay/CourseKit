import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_CONSENT_KEY,
  ANALYTICS_PRODUCTION_ORIGIN,
  applyAnalyticsConsent,
  GA_MEASUREMENT_ID,
  initAnalytics,
  isAnalyticsAllowedOrigin,
  isSensitiveAnalyticsUrl,
  readAnalyticsConsent,
  resetAnalyticsStateForTests,
  sanitizePageLocation,
  sanitizePagePath,
  sanitizePageTitle,
  sanitizeReferrer,
  trackPageView,
} from '../analytics';

function installMockBrowser(
  origin: string,
  referrer = '',
  urlParts: { pathname?: string; search?: string; hash?: string } = {},
) {
  const store = new Map<string, string>();
  const appendedScripts: { src: string; async: boolean; dataset: Record<string, string> }[] = [];

  const mockWindow = {
    location: {
      origin,
      pathname: urlParts.pathname ?? '/',
      search: urlParts.search ?? '',
      hash: urlParts.hash ?? '',
    },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    dataLayer: undefined as unknown[] | undefined,
    gtag: undefined as ((...args: unknown[]) => void) | undefined,
  } as Record<string, unknown>;

  const mockDocument = {
    referrer,
    head: {
      appendChild: (el: { src: string; async: boolean; dataset: Record<string, string> }) => {
        appendedScripts.push(el);
      },
    },
    querySelector: (selector: string) => {
      if (selector.includes(GA_MEASUREMENT_ID) && appendedScripts.length > 0) {
        return appendedScripts[0];
      }
      return null;
    },
    createElement: () => ({ src: '', async: false, dataset: {} as Record<string, string> }),
  };

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', mockDocument);

  return { mockWindow, appendedScripts, store };
}

function getNormalizedDataLayerCalls(mockWindow: Record<string, unknown>): unknown[][] {
  const dl = (mockWindow.dataLayer as unknown[]) ?? [];
  return dl.map((entry) => Array.from(entry as ArrayLike<unknown>));
}

describe('GA4 privacy-safe analytics', () => {
  beforeEach(() => {
    resetAnalyticsStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enables GA4 by default with opt-out support', () => {
    installMockBrowser(ANALYTICS_PRODUCTION_ORIGIN);
    expect(readAnalyticsConsent()).toBe('granted');
  });

  it('allows analytics strictly on https://coursekit-bphc.onrender.com', () => {
    expect(isAnalyticsAllowedOrigin(ANALYTICS_PRODUCTION_ORIGIN)).toBe(true);
    expect(isAnalyticsAllowedOrigin('http://coursekit-bphc.onrender.com')).toBe(false);
    expect(isAnalyticsAllowedOrigin('http://localhost:5173')).toBe(false);
    expect(isAnalyticsAllowedOrigin('http://127.0.0.1:4100')).toBe(false);
    expect(isAnalyticsAllowedOrigin('https://coursekit-bphc.onrender.com:8443')).toBe(false);
    expect(isAnalyticsAllowedOrigin('https://evil-coursekit-bphc.onrender.com')).toBe(false);
  });

  it('does not initialize or send events on non-production origins', () => {
    const { mockWindow, appendedScripts } = installMockBrowser('http://localhost:5173');
    expect(initAnalytics()).toBe(false);
    expect(trackPageView('/builder', '?add=CS%20F211')).toBe(false);
    expect(appendedScripts).toHaveLength(0);
    expect(mockWindow.dataLayer).toBeUndefined();
  });

  it('never loads the GA tag or initializes gtag on OAuth callbacks or URLs with sensitive parameters', () => {
    const sensitiveCases = [
      { pathname: '/api/auth/google/callback', search: '?code=4/0A&state=xyz' },
      { pathname: '/auth/callback', search: '' },
      { pathname: '/oauth/callback', search: '' },
      { pathname: '/login', search: '?authError=Invalid+state' },
      { pathname: '/', search: '?code=secret-oauth-code' },
      { pathname: '/', search: '?state=csrf-token' },
      { pathname: '/', search: '?email=f20250047@hyderabad.bits-pilani.ac.in' },
      { pathname: '/login', search: '', hash: '#access_token=ya29.secret' },
      { pathname: '/dashboard', search: '?token=eyJhbGciOiJIUzI1NiJ9.abc.def' },
    ];

    for (const tc of sensitiveCases) {
      resetAnalyticsStateForTests();
      expect(isSensitiveAnalyticsUrl(tc.pathname, tc.search ?? '', tc.hash ?? '')).toBe(true);

      const { mockWindow, appendedScripts } = installMockBrowser(
        ANALYTICS_PRODUCTION_ORIGIN,
        '',
        tc,
      );
      expect(initAnalytics()).toBe(false);
      expect(trackPageView(tc.pathname, tc.search ?? '', tc.hash ?? '')).toBe(false);
      expect(appendedScripts).toHaveLength(0);
      expect(mockWindow.dataLayer).toBeUndefined();
    }
  });

  it('strips query parameters, hashes, emails, and unknown paths before sending', () => {
    expect(sanitizePagePath('/login?authError=f20250047%40hyderabad.bits-pilani.ac.in')).toBe(
      '/login',
    );
    expect(sanitizePagePath('/builder/?add=CS+F211#section-1')).toBe('/builder');
    expect(sanitizePagePath('/social/f20250047@hyderabad.bits-pilani.ac.in')).toBe('/unknown');
    expect(sanitizePageTitle('/builder')).toBe('Coursekit — Timetable Builder');
    expect(sanitizePageTitle('/unknown')).toBe('Coursekit');
    expect(sanitizePageLocation('/login')).toBe(`${ANALYTICS_PRODUCTION_ORIGIN}/login`);
  });

  it('sanitizes external and internal referrers and drops sensitive internal callback referrers', () => {
    expect(
      sanitizeReferrer(
        'https://accounts.google.com/o/oauth2/auth?code=secret123&state=xyz&login_hint=f20250047@hyderabad.bits-pilani.ac.in',
      ),
    ).toBe('https://accounts.google.com');
    expect(sanitizeReferrer(`${ANALYTICS_PRODUCTION_ORIGIN}/catalogue?dept=CS`)).toBe(
      `${ANALYTICS_PRODUCTION_ORIGIN}/catalogue`,
    );
    expect(
      sanitizeReferrer(`${ANALYTICS_PRODUCTION_ORIGIN}/api/auth/google/callback?code=abc&state=123`),
    ).toBe('');
    expect(sanitizeReferrer(`${ANALYTICS_PRODUCTION_ORIGIN}/login?authError=bad`)).toBe('');
    expect(sanitizeReferrer('javascript:alert(1)')).toBe('');
  });

  it('pushes genuine Arguments objects (not plain Arrays) into dataLayer so gtag.js processes commands, sanitizes automatic event defaults, and deduplicates consecutive views', () => {
    const { mockWindow, appendedScripts } = installMockBrowser(
      ANALYTICS_PRODUCTION_ORIGIN,
      'https://www.google.com/search?q=bits+timetable',
      { pathname: '/', search: '?utm_source=whatsapp' },
    );

    expect(trackPageView('/', '?utm_source=whatsapp')).toBe(true);
    expect(appendedScripts).toHaveLength(1);
    expect(appendedScripts[0].src).toBe(
      `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`,
    );

    const rawDl = (mockWindow.dataLayer as unknown[]) ?? [];
    expect(rawDl.length).toBeGreaterThan(0);
    for (const item of rawDl) {
      expect(Object.prototype.toString.call(item)).toBe('[object Arguments]');
      expect(Array.isArray(item)).toBe(false);
    }

    const calls = getNormalizedDataLayerCalls(mockWindow);
    expect(calls).toContainEqual([
      'consent',
      'default',
      {
        analytics_storage: 'granted',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      },
    ]);
    expect(calls).toContainEqual(['set', 'allow_google_signals', false]);
    expect(calls).toContainEqual(['set', 'allow_ad_personalization_signals', false]);
    expect(calls).toContainEqual([
      'set',
      {
        page_title: 'Coursekit — BITS Hyderabad Timetable Planner',
        page_location: `${ANALYTICS_PRODUCTION_ORIGIN}/`,
        page_path: '/',
        page_referrer: 'https://www.google.com',
        ignore_referrer: true,
      },
    ]);
    expect(calls).toContainEqual([
      'config',
      GA_MEASUREMENT_ID,
      {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        anonymize_ip: true,
        ignore_referrer: true,
        page_title: 'Coursekit — BITS Hyderabad Timetable Planner',
        page_location: `${ANALYTICS_PRODUCTION_ORIGIN}/`,
        page_path: '/',
        page_referrer: 'https://www.google.com',
      },
    ]);
    expect(calls).toContainEqual([
      'event',
      'page_view',
      {
        page_title: 'Coursekit — BITS Hyderabad Timetable Planner',
        page_location: `${ANALYTICS_PRODUCTION_ORIGIN}/`,
        page_path: '/',
        page_referrer: 'https://www.google.com',
      },
    ]);

    // Duplicate consecutive view (even with different non-sensitive query string) must be suppressed
    const countBefore = rawDl.length;
    expect(trackPageView('/', '?ref=nav')).toBe(false);
    expect(rawDl.length).toBe(countBefore);

    // Navigating to /builder?add=CS%20F211 updates global gtag defaults & fires sanitized page_view
    (mockWindow.location as { pathname: string; search: string }).pathname = '/builder';
    (mockWindow.location as { pathname: string; search: string }).search = '?add=CS%20F211';
    expect(trackPageView('/builder', '?add=CS%20F211')).toBe(true);
    const updatedCalls = getNormalizedDataLayerCalls(mockWindow);
    expect(updatedCalls[updatedCalls.length - 2]).toEqual([
      'set',
      {
        page_title: 'Coursekit — Timetable Builder',
        page_location: `${ANALYTICS_PRODUCTION_ORIGIN}/builder`,
        page_path: '/builder',
        page_referrer: '',
        ignore_referrer: true,
      },
    ]);
    expect(updatedCalls[updatedCalls.length - 1]).toEqual([
      'event',
      'page_view',
      {
        page_title: 'Coursekit — Timetable Builder',
        page_location: `${ANALYTICS_PRODUCTION_ORIGIN}/builder`,
        page_path: '/builder',
      },
    ]);
  });

  it('respects opt-out consent and stops sending events when denied', () => {
    const { mockWindow, appendedScripts, store } = installMockBrowser(ANALYTICS_PRODUCTION_ORIGIN);

    applyAnalyticsConsent('denied');
    expect(store.get(ANALYTICS_CONSENT_KEY)).toBe('denied');
    expect(mockWindow[`ga-disable-${GA_MEASUREMENT_ID}`]).toBe(true);
    expect(trackPageView('/')).toBe(false);
    expect(appendedScripts).toHaveLength(0);

    // Re-enabling consent enables tracking
    applyAnalyticsConsent('granted');
    expect(mockWindow[`ga-disable-${GA_MEASUREMENT_ID}`]).toBe(false);
    expect(trackPageView('/')).toBe(true);
    expect(appendedScripts).toHaveLength(1);
  });
});
