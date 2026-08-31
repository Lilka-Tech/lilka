import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type MockAuthProvider, type MockUser, mockUserForProvider, readMockUser, saveMockUser } from '../features/account/account-session';
import {
  type ApiSessionUser,
  buildApiAuthSession,
  clearApiAuthSession,
  isAccessTokenExpired,
  readStoredApiAuthSession,
  saveApiAuthSession,
} from '../features/account/api-auth-session';
import { env } from '../lib/env';
import { apiTrpcClient, setApiTokenGetter, trpcClient } from '../service';

interface AuthContextValue {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: ApiSessionUser | MockUser | null;
  isAuthEnabled: boolean;
  isMockAuth: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  completeGoogleLogin: (credential: string) => Promise<void>;
  mockLogin: (input: { email: string; name: string }) => void;
  mockSocialLogin: (provider: Exclude<MockAuthProvider, 'email'>) => void;
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const GOOGLE_CLIENT_ID = env.VITE_GOOGLE_CLIENT_ID;

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<ApiSessionUser | MockUser | null>(null);
  const sessionRef = useRef(readStoredApiAuthSession());
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
  const memoryRevisionRef = useRef(0);
  const memorySyncPromiseRef = useRef<Promise<void> | null>(null);

  const isAuthEnabled = Boolean(GOOGLE_CLIENT_ID);
  const isMockAuth = !isAuthEnabled;

  useEffect(() => {
    if (!isAuthEnabled) {
      const stored = readMockUser();
      if (stored) {
        setUser(stored);
        setIsAuthenticated(true);
      }
      setIsLoading(false);
      return;
    }

    const storedSession = readStoredApiAuthSession();
    sessionRef.current = storedSession;
    if (storedSession) {
      setUser(storedSession.user);
      setIsAuthenticated(true);
    }
    setIsLoading(false);
  }, [isAuthEnabled]);

  const applyMockUser = useCallback((next: MockUser) => {
    saveMockUser(next);
    setUser(next);
    setIsAuthenticated(true);
  }, []);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    const currentSession = sessionRef.current ?? readStoredApiAuthSession();
    if (!currentSession) return null;

    if (!refreshPromiseRef.current) {
      refreshPromiseRef.current = (async () => {
        try {
          const refreshed = await apiTrpcClient.authRouter.refreshSession.mutate({
            refreshToken: currentSession.refreshToken,
          });
          const nextSession = buildApiAuthSession({
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken,
            expiresIn: refreshed.expiresIn,
            refreshExpiresIn: refreshed.refreshExpiresIn,
            user: refreshed.user,
          });
          sessionRef.current = nextSession;
          saveApiAuthSession(nextSession);
          setUser(nextSession.user);
          setIsAuthenticated(true);
          return nextSession.accessToken;
        } catch {
          clearApiAuthSession();
          sessionRef.current = null;
          setUser(null);
          setIsAuthenticated(false);
          return null;
        } finally {
          refreshPromiseRef.current = null;
        }
      })();
    }

    return refreshPromiseRef.current;
  }, []);

  const completeGoogleLogin = useCallback(async (credential: string) => {
    const session = await apiTrpcClient.authRouter.signInWithGoogle.mutate({ idToken: credential });
    const nextSession = buildApiAuthSession({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
      refreshExpiresIn: session.refreshExpiresIn,
      user: session.user,
    });
    sessionRef.current = nextSession;
    saveApiAuthSession(nextSession);
    setUser(nextSession.user);
    setIsAuthenticated(true);
  }, []);

  const mockLogin = useCallback(
    (input: { email: string; name: string }) => {
      if (!isMockAuth) return;
      applyMockUser({ email: input.email, name: input.name, provider: 'email' });
    },
    [applyMockUser, isMockAuth],
  );

  const mockSocialLogin = useCallback(
    (provider: Exclude<MockAuthProvider, 'email'>) => {
      if (!isMockAuth) return;
      applyMockUser(mockUserForProvider(provider));
    },
    [applyMockUser, isMockAuth],
  );

  const login = useCallback(async () => {
    // Google login is initiated from LoginPage via the GoogleLogin button.
  }, []);

  const logout = useCallback(async () => {
    localStorage.removeItem('lilka:active-tenant-id');
    if (isMockAuth) {
      saveMockUser(null);
      setUser(null);
      setIsAuthenticated(false);
      return;
    }

    const refreshToken = sessionRef.current?.refreshToken ?? readStoredApiAuthSession()?.refreshToken;
    clearApiAuthSession();
    sessionRef.current = null;
    refreshPromiseRef.current = null;

    if (refreshToken) {
      try {
        await apiTrpcClient.authRouter.signOut.mutate({ refreshToken });
      } catch {
        /* best-effort revoke */
      }
    }

    setUser(null);
    setIsAuthenticated(false);
  }, [isMockAuth]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (isMockAuth) return null;

    const currentSession = sessionRef.current ?? readStoredApiAuthSession();
    if (!currentSession) return null;

    if (!isAccessTokenExpired(currentSession)) {
      return currentSession.accessToken;
    }

    return refreshAccessToken();
  }, [isMockAuth, refreshAccessToken]);

  useEffect(() => {
    setApiTokenGetter(getAccessToken);
  }, [getAccessToken]);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated || isMockAuth) {
      void trpcClient.userSettingsRouter.syncActiveAccount.mutate({ userId: null });
      memoryRevisionRef.current = 0;
      return;
    }
    let disposed = false;
    const performMemorySync = async (pullFirst: boolean) => {
      const profile = await apiTrpcClient.userRouter.getMyProfile.query();
      await trpcClient.userSettingsRouter.syncActiveAccount.mutate({ userId: profile.id });
      if (pullFirst) {
        const remote = await apiTrpcClient.userRouter.getMyMemory.query();
        memoryRevisionRef.current = remote.revision;
        if (remote.snapshot.profile || remote.snapshot.entries.length || remote.snapshot.scopeSetting) {
          await trpcClient.memoryRouter.importUserMemory.mutate({ snapshot: remote.snapshot });
        }
      }
      const local = await trpcClient.memoryRouter.exportUserMemory.query();
      try {
        const pushed = await apiTrpcClient.userRouter.updateMyMemory.mutate({
          expectedRevision: memoryRevisionRef.current,
          snapshot: local.snapshot,
        });
        memoryRevisionRef.current = pushed.revision;
      } catch {
        const latest = await apiTrpcClient.userRouter.getMyMemory.query();
        memoryRevisionRef.current = latest.revision;
        await trpcClient.memoryRouter.importUserMemory.mutate({ snapshot: latest.snapshot });
      }
    };
    const syncMemory = (pullFirst: boolean) => {
      if (memorySyncPromiseRef.current) return memorySyncPromiseRef.current;
      memorySyncPromiseRef.current = performMemorySync(pullFirst).finally(() => {
        memorySyncPromiseRef.current = null;
      });
      return memorySyncPromiseRef.current;
    };
    void syncMemory(true).catch(() => undefined);
    const interval = window.setInterval(() => {
      if (!disposed) void syncMemory(false).catch(() => undefined);
    }, 30_000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      memorySyncPromiseRef.current = null;
    };
  }, [isAuthenticated, isLoading, isMockAuth]);

  const value = useMemo(
    () => ({
      isAuthenticated,
      isLoading,
      user,
      isAuthEnabled,
      isMockAuth,
      login,
      logout,
      completeGoogleLogin,
      mockLogin,
      mockSocialLogin,
      getAccessToken,
    }),
    [isAuthenticated, isLoading, user, isAuthEnabled, isMockAuth, login, logout, completeGoogleLogin, mockLogin, mockSocialLogin, getAccessToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
