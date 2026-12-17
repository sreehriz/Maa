import { createContext, useCallback, useMemo, useState, type ReactNode } from 'react';
import { authService } from '@/services/authService';
import { assistantApiClient } from '@/services/assistantApiClient';
import { mlApiClient } from '@/services/mlApiClient';
import type { AuthContextValue, AuthUser, SupportedLanguage } from '@/types/auth';

export const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [language, setLanguage] = useState<SupportedLanguage>('en');

  const loginAsMother = useCallback((authenticatedUser: AuthUser) => {
    setUser(authenticatedUser);
  }, []);

  const loginAsAsha = useCallback((authenticatedUser: AuthUser) => {
    setUser(authenticatedUser);
  }, []);

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      await assistantApiClient.logoutServerSession();
      await authService.logout();
      mlApiClient.clearSession();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      language,
      setLanguage,
      loginAsMother,
      loginAsAsha,
      logout,
    }),
    [user, isLoading, language, loginAsMother, loginAsAsha, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
