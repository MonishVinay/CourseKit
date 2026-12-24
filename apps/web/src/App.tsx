import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AnalyticsProvider, AnalyticsRouteTracker } from './context/AnalyticsContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CatalogueProvider } from './context/CatalogueContext';
import { ThemeProvider } from './context/ThemeContext';
import { BuilderPage } from './pages/BuilderPage';
import { CataloguePage } from './pages/CataloguePage';
import { DashboardPage } from './pages/DashboardPage';
import { LandingLoginPage } from './pages/LandingLoginPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { RegisterPage } from './pages/RegisterPage';
import { SettingsPage } from './pages/SettingsPage';
import { SocialPage } from './pages/SocialPage';

function RequireStudent({ children }: { children: React.ReactNode }) {
  const { student, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-sm text-zinc-500">
        Loading Coursekit...
      </div>
    );
  }
  if (!student) {
    return <Navigate to="/login" replace />;
  }
  if (!student.onboardingCompleted) {
    return <Navigate to="/onboarding" replace />;
  }
  return <>{children}</>;
}

function RequireLoginOnly({ children }: { children: React.ReactNode }) {
  const { student, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-sm text-zinc-500">
        Loading Coursekit...
      </div>
    );
  }
  if (!student) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AnalyticsProvider>
          <AnalyticsRouteTracker />
          <AuthProvider>
            <CatalogueProvider>
            <Routes>
              <Route path="/" element={<LandingLoginPage />} />
              <Route path="/login" element={<LandingLoginPage />} />
              <Route
                path="/onboarding"
                element={
                  <RequireLoginOnly>
                    <OnboardingPage />
                  </RequireLoginOnly>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <RequireStudent>
                    <DashboardPage />
                  </RequireStudent>
                }
              />
              <Route
                path="/catalogue"
                element={
                  <RequireStudent>
                    <CataloguePage />
                  </RequireStudent>
                }
              />
              <Route
                path="/builder"
                element={
                  <RequireStudent>
                    <BuilderPage />
                  </RequireStudent>
                }
              />
              <Route
                path="/register"
                element={
                  <RequireStudent>
                    <RegisterPage />
                  </RequireStudent>
                }
              />
              <Route
                path="/social"
                element={
                  <RequireStudent>
                    <SocialPage />
                  </RequireStudent>
                }
              />
              <Route
                path="/settings"
                element={
                  <RequireStudent>
                    <SettingsPage />
                  </RequireStudent>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </CatalogueProvider>
        </AuthProvider>
        </AnalyticsProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
export default App;
