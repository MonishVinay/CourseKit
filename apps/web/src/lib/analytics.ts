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

const SENSITIVE_PARAM_KEYS = new Set([
  'code',
  'state',
  'scope',
  'authuser',
  'hd',
  'prompt',
  'id_token',
  'access_token',
  'refresh_token',
  'token',
  'session',
  'session_id',
  'autherror',
  'error',
  'error_description',
  'email',
  'login_hint',
  'user',
  'username',
  'secret',
  'key',
  'password',
  'credential',
]);

const SENSITIVE_VALUE_RE = /@|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i;
const OAUTH_OR_CALLBACK_PATH_RE = /(?:^\/api\/auth(?:\/|$)|callback|oauth)/i;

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

function hasSensitiveParams(rawParams: string): boolean {
  const cleaned = rawParams.replace(/^[?#]+/, '');
  if (!cleaned) return false;
  if (SENSITIVE_VALUE_RE.test(cleaned)) return true;

  const params = new URLSearchParams(cleaned);
  for (const [rawKey, rawVal] of params.entries()) {
    const key = rawKey.trim().toLowerCase();
    if (SENSITIVE_PARAM_KEYS.has(key)) return true;
    if (SENSITIVE_VALUE_RE.test(rawVal)) return true;
  }
  return false;
}

export function isSensitiveAnalyticsUrl(
  rawPathname: string,
  rawSearch = '',
  rawHash = '',
): boolean {
  const pathPart = (rawPathname.split(/[?#]/, 1)[0] ?? '/').trim();
  const inlineQueryIndex = rawPathname.search(/[?#]/);
  const inlineParams = inlineQueryIndex >= 0 ? rawPathname.slice(inlineQueryIndex) : '';

  if (OAUTH_OR_CALLBACK_PATH_RE.test(pathPart) || SENSITIVE_VALUE_RE.test(pathPart)) {
    return true;
  }

  return (
    hasSensitiveParams(inlineParams) ||
    hasSensitiveParams(rawSearch) ||
    hasSensitiveParams(rawHash)
  );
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
      if (isSensitiveAnalyticsUrl(parsed.pathname, parsed.search, parsed.hash)) {
        return '';
      }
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
    win.gtag = function gtag() {
      // Google's gtag.js inspects Object.prototype.toString.call(item) === '[object Arguments]'
      // and ignores plain Arrays pushed via rest parameters (...args).
      // eslint-disable-next-line prefer-rest-params
      (win.dataLayer = win.dataLayer || []).push(arguments);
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

export function initAnalytics(
  rawPathname?: string,
  rawSearch?: string,
  rawHash?: string,
): boolean {
  const win = getAnalyticsWindow();
  if (!win) return false;
  if (!isAnalyticsAllowedOrigin(win.location.origin)) {
    return false;
  }

  const pathname = rawPathname ?? win.location.pathname;
  const search = rawSearch ?? win.location.search ?? '';
  const hash = rawHash ?? win.location.hash ?? '';

  if (isSensitiveAnalyticsUrl(pathname, search, hash)) {
    return false;
  }

  if (readAnalyticsConsent() !== 'granted') {
    win[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
    return false;
  }

  win[`ga-disable-${GA_MEASUREMENT_ID}`] = false;

  if (initialized) return true;
  initialized = true;

  const initialPath = sanitizePagePath(pathname);
  const initialTitle = sanitizePageTitle(initialPath);
  const initialLocation = sanitizePageLocation(initialPath);
  const initialReferrer =
    typeof document !== 'undefined' ? sanitizeReferrer(document.referrer) : '';

  const gtag = ensureGtagStub(win);
  gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  gtag('set', 'allow_google_signals', false);
  gtag('set', 'allow_ad_personalization_signals', false);
  gtag('set', {
    page_title: initialTitle,
    page_location: initialLocation,
    page_path: initialPath,
    page_referrer: initialReferrer,
    ignore_referrer: true,
  });
  gtag('js', new Date());
  gtag('config', GA_MEASUREMENT_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    anonymize_ip: true,
    ignore_referrer: true,
    page_title: initialTitle,
    page_location: initialLocation,
    page_path: initialPath,
    page_referrer: initialReferrer,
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

export function trackPageView(
  rawPathname: string,
  rawSearch = '',
  rawHash = '',
): boolean {
  const win = getAnalyticsWindow();
  if (!win) return false;
  if (!isAnalyticsAllowedOrigin(win.location.origin)) {
    return false;
  }

  const effectiveSearch = rawSearch || win.location.search || '';
  const effectiveHash = rawHash || win.location.hash || '';
  if (isSensitiveAnalyticsUrl(rawPathname, effectiveSearch, effectiveHash)) {
    return false;
  }

  if (readAnalyticsConsent() !== 'granted') {
    return false;
  }

  const pagePath = sanitizePagePath(rawPathname);
  if (lastTrackedPath === pagePath) {
    return false;
  }

  if (!initAnalytics(rawPathname, effectiveSearch, effectiveHash)) {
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

  // Keep global gtag defaults sanitized so automatic GA4 events (session_start,
  // first_visit, user_engagement, scroll) also never read raw URLs, titles, or referrers.
  win.gtag?.('set', {
    page_title: pageTitle,
    page_location: pageLocation,
    page_path: pagePath,
    page_referrer: pageReferrer,
    ignore_referrer: true,
  });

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
