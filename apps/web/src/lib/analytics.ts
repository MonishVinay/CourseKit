export const GA_MEASUREMENT_ID = 'G-7VJ6QJTVDK';
export const ANALYTICS_PRODUCTION_ORIGIN = 'https://coursekit-bphc.onrender.com';
export const ANALYTICS_CONSENT_KEY = 'coursekit_analytics_consent';

export type AnalyticsConsent = 'granted' | 'denied';

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Coursekit — BITS Hyderabad Timetable Planner',
  '/login': 'Coursekit — Sign In',
  '/onboarding': 'Coursekit — Onboarding',
  '/dashboard': 'Coursekit — Dashboard',
  '/catalogue': 'Coursekit — Course Catalogue & CDCs',
  '/builder': 'Coursekit — Timetable Builder',
  '/register': 'Coursekit — Registration',
  '/social': 'Coursekit — Social',
  '/settings': 'Coursekit — Settings',
};

type GtagCommand = (...args: unknown[]) => void;

interface AnalyticsWindow extends Window {
  dataLayer?: unknown[];
  gtag?: GtagCommand;
  [key: `ga-disable-${string}`]: boolean | undefined;
}

let initialized = false;
let lastTrackedPath: string | null = null;
let hasTrackedInitialLoad = false;

export function isAnalyticsAllowedOrigin(origin: string): boolean {
  return origin === ANALYTICS_PRODUCTION_ORIGIN;
}

export function sanitizePagePath(rawPathname: string): string {
  const withoutQueryOrHash = rawPathname.split(/[?#]/, 1)[0] ?? '/';
  const collapsed = withoutQueryOrHash.replace(/\/{2,}/g, '/');
  const normalized = collapsed === '/' ? '/' : collapsed.replace(/\/+$/, '') || '/';
  return Object.prototype.hasOwnProperty.call(ROUTE_TITLES, normalized) ? normalized : '/unknown';
}

export function sanitizePageTitle(sanitizedPath: string): string {
  return Object.prototype.hasOwnProperty.call(ROUTE_TITLES, sanitizedPath)
    ? ROUTE_TITLES[sanitizedPath]
    : 'Coursekit';
}

export function sanitizePageLocation(sanitizedPath: string): string {
  return `${ANALYTICS_PRODUCTION_ORIGIN}${sanitizedPath}`;
}

export function sanitizeReferrer(rawReferrer: string): string {
  const trimmed = rawReferrer.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (parsed.origin === ANALYTICS_PRODUCTION_ORIGIN) {
      return `${ANALYTICS_PRODUCTION_ORIGIN}${sanitizePagePath(parsed.pathname)}`;
    }
    // Strip path, query parameters, hashes, and any credentials from external referrers
    return parsed.origin && parsed.origin !== 'null' ? parsed.origin : '';
  } catch {
    return '';
  }
}

export function readAnalyticsConsent(): AnalyticsConsent {
  if (typeof window === 'undefined') return 'granted';
  try {
    const raw = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    if (raw === 'denied' || raw === 'granted') return raw;
  } catch {
    // Ignore storage access errors
  }
  return 'granted';
}

function getAnalyticsWindow(): AnalyticsWindow | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as AnalyticsWindow;
}

function ensureGtagStub(win: AnalyticsWindow): GtagCommand {
  if (!Array.isArray(win.dataLayer)) {
    win.dataLayer = [];
  }
  if (typeof win.gtag !== 'function') {
    win.gtag = function gtag(...args: unknown[]) {
      win.dataLayer!.push(args);
    };
  }
  return win.gtag;
}

export function applyAnalyticsConsent(consent: AnalyticsConsent): void {
  const win = getAnalyticsWindow();
  if (!win) return;

  try {
    win.localStorage.setItem(ANALYTICS_CONSENT_KEY, consent);
  } catch {
    // Ignore storage access errors
  }

  win[`ga-disable-${GA_MEASUREMENT_ID}`] = consent === 'denied';

  if (typeof win.gtag === 'function') {
    win.gtag('consent', 'update', {
      analytics_storage: consent,
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  }

  if (consent === 'denied') {
    lastTrackedPath = null;
  }
}

export function initAnalytics(): boolean {
  const win = getAnalyticsWindow();
  if (!win) return false;
  if (!isAnalyticsAllowedOrigin(win.location.origin)) {
    return false;
  }
  if (readAnalyticsConsent() !== 'granted') {
    win[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
    return false;
  }

  win[`ga-disable-${GA_MEASUREMENT_ID}`] = false;

  if (initialized) return true;
  initialized = true;

  const gtag = ensureGtagStub(win);
  gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  gtag('js', new Date());
  gtag('set', 'allow_google_signals', false);
  gtag('set', 'allow_ad_personalization_signals', false);
  gtag('config', GA_MEASUREMENT_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    anonymize_ip: true,
  });

  if (
    typeof document !== 'undefined' &&
    !document.querySelector(`script[data-coursekit-ga="${GA_MEASUREMENT_ID}"]`)
  ) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
    script.dataset.coursekitGa = GA_MEASUREMENT_ID;
    document.head.appendChild(script);
  }

  return true;
}

export function trackPageView(rawPathname: string): boolean {
  const win = getAnalyticsWindow();
  if (!win) return false;
  if (!isAnalyticsAllowedOrigin(win.location.origin)) {
    return false;
  }
  if (readAnalyticsConsent() !== 'granted') {
    return false;
  }

  const pagePath = sanitizePagePath(rawPathname);
  if (lastTrackedPath === pagePath) {
    return false;
  }

  if (!initAnalytics()) {
    return false;
  }

  const pageTitle = sanitizePageTitle(pagePath);
  const pageLocation = sanitizePageLocation(pagePath);
  const pageReferrer =
    !hasTrackedInitialLoad && typeof document !== 'undefined'
      ? sanitizeReferrer(document.referrer)
      : '';

  lastTrackedPath = pagePath;
  hasTrackedInitialLoad = true;

  const payload: Record<string, string> = {
    page_title: pageTitle,
    page_location: pageLocation,
    page_path: pagePath,
  };
  if (pageReferrer) {
    payload.page_referrer = pageReferrer;
  }

  win.gtag?.('event', 'page_view', payload);
  return true;
}

export function resetAnalyticsStateForTests(): void {
  initialized = false;
  lastTrackedPath = null;
  hasTrackedInitialLoad = false;
}
