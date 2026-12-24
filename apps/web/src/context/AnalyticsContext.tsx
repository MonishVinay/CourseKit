import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  applyAnalyticsConsent,
  isAnalyticsAllowedOrigin,
  readAnalyticsConsent,
  trackPageView,
  type AnalyticsConsent,
} from '../lib/analytics';

interface AnalyticsContextValue {
  consent: AnalyticsConsent;
  isProductionDomain: boolean;
  setConsent: (next: AnalyticsConsent) => void;
  toggleConsent: () => void;
}

const AnalyticsContext = createContext<AnalyticsContextValue | null>(null);

export function AnalyticsProvider({ children }: { children: React.ReactNode }) {
  const [consent, setConsentState] = useState<AnalyticsConsent>(() => readAnalyticsConsent());
  const isProductionDomain =
    typeof window !== 'undefined' && isAnalyticsAllowedOrigin(window.location.origin);

  const setConsent = useCallback((next: AnalyticsConsent) => {
    setConsentState(next);
    applyAnalyticsConsent(next);
    if (next === 'granted' && typeof window !== 'undefined') {
      trackPageView(
        window.location.pathname,
        window.location.search,
        window.location.hash,
      );
    }
  }, []);

  const toggleConsent = useCallback(() => {
    setConsent(consent === 'granted' ? 'denied' : 'granted');
  }, [consent, setConsent]);

  const value = useMemo(
    () => ({ consent, isProductionDomain, setConsent, toggleConsent }),
    [consent, isProductionDomain, setConsent, toggleConsent],
  );

  return <AnalyticsContext.Provider value={value}>{children}</AnalyticsContext.Provider>;
}

export function AnalyticsRouteTracker() {
  const location = useLocation();
  const { consent } = useAnalytics();

  useEffect(() => {
    if (consent === 'granted') {
      trackPageView(location.pathname, location.search, location.hash);
    }
  }, [location.pathname, location.search, location.hash, consent]);

  return null;
}

export function useAnalytics(): AnalyticsContextValue {
  const ctx = useContext(AnalyticsContext);
  if (!ctx) {
    throw new Error('useAnalytics must be used inside AnalyticsProvider');
  }
  return ctx;
}
