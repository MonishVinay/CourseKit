import type { StudentPrivateProfile } from '@coursekit/shared';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError, type AuthConfig } from '../lib/api';

interface AuthContextValue {
  student: StudentPrivateProfile | null;
  authConfig: AuthConfig | null;
  loading: boolean;
  refreshMe: () => Promise<StudentPrivateProfile | null>;
  setStudent: React.Dispatch<React.SetStateAction<StudentPrivateProfile | null>>;
  logout: () => Promise<void>;
  devLogin: (email: string) => Promise<StudentPrivateProfile>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [student, setStudent] = useState<StudentPrivateProfile | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const res = await api.getMe();
      setStudent(res.student);
      return res.student;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStudent(null);
        return null;
      }
      throw err;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cfg, me] = await Promise.all([
          api.getAuthConfig().catch(() => null),
          api
            .getMe()
            .then((r) => r.student)
            .catch(() => null),
        ]);
        if (!active) return;
        setAuthConfig(cfg);
        setStudent(me);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setStudent(null);
  }, []);

  const devLogin = useCallback(async (email: string) => {
    const res = await api.devLogin(email);
    setStudent(res.student);
    return res.student;
  }, []);

  return (
    <AuthContext.Provider
      value={{ student, authConfig, loading, refreshMe, setStudent, logout, devLogin }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
