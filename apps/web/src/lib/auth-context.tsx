'use client';

import * as React from 'react';
import {
  apiFetch,
  clearAccessToken,
  refreshAccessToken,
  setAccessToken,
} from './api-client';
import {
  fetchCurrentUser,
  type AuthSessionResponse,
  type AuthUser,
  type LoginCredentials,
  type RegisterCredentials,
} from './auth-api';
import { disconnectRealtimeSocket } from './socket-client';

export type { AuthUser, LoginCredentials, RegisterCredentials } from './auth-api';
export { fetchCurrentUser } from './auth-api';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (credentials: LoginCredentials) => Promise<AuthUser>;
  register: (credentials: RegisterCredentials) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(true);

  const refreshUser = React.useCallback(async (): Promise<AuthUser | null> => {
    try {
      const me = await fetchCurrentUser();
      setUser(me);
      return me;
    } catch {
      clearAccessToken();
      setUser(null);
      return null;
    }
  }, []);

  React.useEffect(() => {
    let active = true;

    async function bootstrapSession(): Promise<void> {
      try {
        const token = await refreshAccessToken();
        if (!active) {
          return;
        }
        if (!token) {
          setUser(null);
          return;
        }
        const me = await fetchCurrentUser();
        if (active) {
          setUser(me);
        }
      } catch {
        if (active) {
          clearAccessToken();
          setUser(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void bootstrapSession();

    return () => {
      active = false;
    };
  }, []);

  const login = React.useCallback(
    async (credentials: LoginCredentials): Promise<AuthUser> => {
      const response = await apiFetch<AuthSessionResponse>('/api/auth/login', {
        method: 'POST',
        body: credentials,
        skipAuthRefresh: true,
      });
      setAccessToken(response.accessToken);
      setUser(response.user);
      return response.user;
    },
    [],
  );

  const register = React.useCallback(
    async (credentials: RegisterCredentials): Promise<AuthUser> => {
      const response = await apiFetch<AuthSessionResponse>(
        '/api/auth/register',
        {
          method: 'POST',
          body: credentials,
          skipAuthRefresh: true,
        },
      );
      setAccessToken(response.accessToken);
      setUser(response.user);
      return response.user;
    },
    [],
  );

  const logout = React.useCallback(async (): Promise<void> => {
    try {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        skipAuthRefresh: true,
      });
    } catch {
      // Clear local session regardless of server logout response
    } finally {
      clearAccessToken();
      disconnectRealtimeSocket();
      setUser(null);
    }
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, isLoading, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
