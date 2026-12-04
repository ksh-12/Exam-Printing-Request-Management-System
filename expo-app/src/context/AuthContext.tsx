import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { onUnauthorized } from '@/services/api';
import { authService, type RegisterInput } from '@/services/authService';
import { invalidateApiCache } from '@/services/requestCache';
import { tokenStorage } from '@/services/tokenStorage';
import type { AuthUser } from '@/services/types';

type AuthContextValue = {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: (user: AuthUser) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const clearSession = useCallback(async () => {
    await tokenStorage.clear();
    invalidateApiCache();
    setUser(null);
  }, []);

  useEffect(() => {
    onUnauthorized(() => {
      void clearSession();
    });

    (async () => {
      try {
        if (await tokenStorage.get()) {
          setUser(await authService.me());
        }
      } catch {
        await clearSession();
      } finally {
        setIsLoading(false);
      }
    })();

    return () => onUnauthorized(null);
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      login: async (email, password) => {
        invalidateApiCache();
        setUser(await authService.login(email, password));
      },
      register: async (input) => {
        invalidateApiCache();
        setUser(await authService.register(input));
      },
      logout: async () => {
        await authService.logout().catch(() => undefined);
        invalidateApiCache();
        setUser(null);
      },
      refreshUser: async () => setUser(await authService.me()),
      setUser,
    }),
    [user, isLoading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
