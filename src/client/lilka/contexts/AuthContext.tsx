import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';
import { type MockAuthProvider, type MockUser, mockUserForProvider, readMockUser, saveMockUser } from '../features/account/account-session';
import {
  type ApiSessionUser,
  buildApiAuthSession,
  clearApiAuthSession,
  isAccessTokenExpired,
  readStoredApiAuthSession,
  saveApiAuthSession,
} from '../features/account/api-auth-session';
import { type DesktopSignInSession, runDesktopGoogleSignIn } from '../features/account/desktop-google-sign-in';
import { nextRemoteSessionRevision, readActiveRemoteTenant, syncDesktopRemoteSession } from '../features/account/desktop-remote-session';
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
  startDesktopGoogleLogin: () => Promise<void>;
  cancelDesktopGoogleLogin: () => void;
  desktopSignInPending: boolean;
  desktopSignInUrl: string | null;
  mockLogin: (input: { email: string; name: string }) => void;
  mockSocialLogin: (provider: Exclude<MockAuthProvider, 'email'>) => void;
  getAccessToken: () => Promise<string | null>;
  remoteSessionStatus: 'disconnected' | 'syncing' | 'ready' | 'error';
  remoteTenantId: string | null;
  selectRemoteTenant: (tenantId: string | null) => Promise<void>;
  retryRemoteSession: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const GOOGLE_CLIENT_ID = env.VITE_GOOGLE_CLIENT_ID;
const LOCAL_PREFERENCES_PREFIX = 'lilka:private-preferences:';

type LocalPreferenceSnapshot = {
  defaultTemperature: number | null;
  defaultTopP: number | null;
  defaultPresencePenalty: number | null;
  defaultFrequencyPenalty: number | null;
  defaultTimeout: number;
  contextWindowCapTokens: number | null;
  transcriptionLanguage: string | null;
  notifications?: {
    taskCompleted: boolean;
    taskFailed: boolean;
    triggerFailed: boolean;
    agentMessage: boolean;
    conversationReply?: boolean;
    needsAttention?: boolean;
    evalProposal: boolean;
    autoApplyEvalPolicy: AutoApplyEvalPolicy;
    agencyCompleted: boolean;
    agencyFailed?: boolean;
  };
};

function readLocalPreferenceSnapshot(principal: string): LocalPreferenceSnapshot | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFERENCES_PREFIX}${principal}`);
    return raw ? (JSON.parse(raw) as LocalPreferenceSnapshot) : null;
  } catch {
    return null;
  }
}

function writeLocalPreferenceSnapshot(principal: string, snapshot: LocalPreferenceSnapshot) {
  try {
    localStorage.setItem(`${LOCAL_PREFERENCES_PREFIX}${principal}`, JSON.stringify(snapshot));
  } catch {
    // Private local preferences still work through SQLite when storage is unavailable.
  }
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<ApiSessionUser | MockUser | null>(null);
  const sessionRef = useRef(readStoredApiAuthSession());
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
  const preferencesRevisionRef = useRef(0);
  const preferencesSyncPromiseRef = useRef<Promise<void> | null>(null);
  const preferencePrincipalRef = useRef('offline');
  const authGenerationRef = useRef(0);
  const remoteGenerationRef = useRef(0);
  const [remoteSessionStatus, setRemoteSessionStatus] = useState<AuthContextValue['remoteSessionStatus']>('disconnected');
  const [remoteTenantId, setRemoteTenantId] = useState(readActiveRemoteTenant);
  const [remoteSyncNonce, setRemoteSyncNonce] = useState(0);
  const [boundAccountSubject, setBoundAccountSubject] = useState<string | null>(null);
  const desktopSignInAbortRef = useRef<AbortController | null>(null);
  const [desktopSignInPending, setDesktopSignInPending] = useState(false);
  const [desktopSignInUrl, setDesktopSignInUrl] = useState<string | null>(null);
  const cancelDesktopGoogleLogin = useCallback(() => {
    const pending = desktopSignInAbortRef.current;
    if (!pending) return;
    pending.abort();
    desktopSignInAbortRef.current = null;
    authGenerationRef.current += 1;
    refreshPromiseRef.current = null;
    setDesktopSignInPending(false);
    setDesktopSignInUrl(null);
  }, []);
  useEffect(() => () => cancelDesktopGoogleLogin(), [cancelDesktopGoogleLogin]);
  const retryRemoteSession = useCallback(() => setRemoteSyncNonce((value) => value + 1), []);
  const clearRemoteSession = useCallback(async () => {
    remoteGenerationRef.current += 1;
    setRemoteSessionStatus('disconnected');
    setBoundAccountSubject(null);
    await syncDesktopRemoteSession(null, null);
    await trpcClient.userSettingsRouter.syncActiveAccount.mutate({ userId: null, clientRevision: nextRemoteSessionRevision() });
  }, []);
  const selectRemoteTenant = useCallback(
    async (tenantId: string | null) => {
      cancelDesktopGoogleLogin();
      await clearRemoteSession();
      if (tenantId) localStorage.setItem('lilka:active-tenant-id', tenantId);
      else localStorage.removeItem('lilka:active-tenant-id');
      setRemoteTenantId(tenantId);
      window.dispatchEvent(new window.Event('lilka:remote-tenant-changed'));
      retryRemoteSession();
    },
    [cancelDesktopGoogleLogin, clearRemoteSession, retryRemoteSession],
  );

  const isAuthEnabled = Boolean(GOOGLE_CLIENT_ID);
  const isMockAuth = useMemo(() => {
    if (user && 'provider' in user) return true;
    if (user && 'sub' in user) return false;
    return !isAuthEnabled;
  }, [user, isAuthEnabled]);

  useEffect(() => {
    // A valid existing API session can renew without the optional Google sign-in UI.
    const storedSession = readStoredApiAuthSession();
    sessionRef.current = storedSession;
    if (storedSession) {
      setUser(storedSession.user);
      setIsAuthenticated(true);
    } else {
      const mockUser = readMockUser();
      if (mockUser) {
        setUser(mockUser);
        setIsAuthenticated(true);
      }
    }
    setIsLoading(false);
  }, []);

  const applyMockUser = useCallback(
    (next: MockUser) => {
      cancelDesktopGoogleLogin();
      authGenerationRef.current += 1;
      refreshPromiseRef.current = null;
      void clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
      sessionRef.current = null;
      clearApiAuthSession();
      saveMockUser(next);
      setUser(next);
      setIsAuthenticated(true);
    },
    [cancelDesktopGoogleLogin, clearRemoteSession],
  );

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    const currentSession = sessionRef.current ?? readStoredApiAuthSession();
    if (!currentSession) return null;

    const authGeneration = authGenerationRef.current;
    if (!refreshPromiseRef.current) {
      const pending = (async () => {
        try {
          const refreshed = await apiTrpcClient.authRouter.refreshSession.mutate({
            refreshToken: currentSession.refreshToken,
          });
          if (authGeneration !== authGenerationRef.current) return null;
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
          retryRemoteSession();
          return nextSession.accessToken;
        } catch (error) {
          if (authGeneration !== authGenerationRef.current) return null;
          const failure = error as { data?: { httpStatus?: number; code?: string }; shape?: { data?: { httpStatus?: number } } };
          const status = failure?.data?.httpStatus ?? failure?.shape?.data?.httpStatus;
          if (status !== 401 && status !== 403 && failure?.data?.code !== 'UNAUTHORIZED' && failure?.data?.code !== 'FORBIDDEN') {
            // Network/timeout/5xx cannot establish that a renewable session was
            // revoked. Keep its refresh token; never return the expired access token.
            remoteGenerationRef.current += 1;
            setRemoteSessionStatus('error');
            void syncDesktopRemoteSession(null, null).catch(() => undefined);
            return null;
          }
          void clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
          clearApiAuthSession();
          sessionRef.current = null;
          setUser(null);
          setIsAuthenticated(false);
          return null;
        }
      })();
      refreshPromiseRef.current = pending;
      void pending
        .finally(() => {
          if (refreshPromiseRef.current === pending) refreshPromiseRef.current = null;
        })
        .catch(() => undefined);
    }

    return refreshPromiseRef.current;
  }, [clearRemoteSession, retryRemoteSession]);

  const adoptApiSession = useCallback(
    (session: DesktopSignInSession) => {
      const nextSession = buildApiAuthSession(session);
      saveMockUser(null);
      sessionRef.current = nextSession;
      saveApiAuthSession(nextSession);
      setUser(nextSession.user);
      setIsAuthenticated(true);
      retryRemoteSession();
    },
    [retryRemoteSession],
  );

  const completeGoogleLogin = useCallback(
    async (credential: string) => {
      cancelDesktopGoogleLogin();
      const authGeneration = ++authGenerationRef.current;
      refreshPromiseRef.current = null;
      await clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
      const session = await apiTrpcClient.authRouter.signInWithGoogle.mutate({
        idToken: credential,
      });
      if (authGeneration !== authGenerationRef.current) return;
      adoptApiSession(session);
    },
    [adoptApiSession, cancelDesktopGoogleLogin, clearRemoteSession],
  );

  const startDesktopGoogleLogin = useCallback(async () => {
    cancelDesktopGoogleLogin();
    const controller = new AbortController();
    desktopSignInAbortRef.current = controller;
    const authGeneration = ++authGenerationRef.current;
    refreshPromiseRef.current = null;
    setDesktopSignInPending(true);
    setDesktopSignInUrl(null);
    try {
      await clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
      const session = await runDesktopGoogleSignIn(controller.signal, (url) => {
        if (!controller.signal.aborted && authGeneration === authGenerationRef.current) setDesktopSignInUrl(url);
      });
      if (controller.signal.aborted || authGeneration !== authGenerationRef.current) return;
      adoptApiSession(session);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (desktopSignInAbortRef.current === controller) {
        desktopSignInAbortRef.current = null;
        setDesktopSignInPending(false);
        setDesktopSignInUrl(null);
      }
    }
  }, [adoptApiSession, cancelDesktopGoogleLogin, clearRemoteSession]);

  const mockLogin = useCallback(
    (input: { email: string; name: string }) => {
      if (!isMockAuth) return;
      applyMockUser({
        email: input.email,
        name: input.name,
        provider: 'email',
      });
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
    cancelDesktopGoogleLogin();
    authGenerationRef.current += 1;
    const refreshToken = sessionRef.current?.refreshToken ?? readStoredApiAuthSession()?.refreshToken;
    sessionRef.current = null;
    refreshPromiseRef.current = null;
    clearApiAuthSession();
    setUser(null);
    setIsAuthenticated(false);
    await clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
    await trpcClient.userSettingsRouter.syncActiveAccount.mutate({ userId: null, clientRevision: nextRemoteSessionRevision() }).catch(() => undefined);
    localStorage.removeItem('lilka:active-tenant-id');
    setRemoteTenantId(null);
    if (isMockAuth) {
      saveMockUser(null);
      setUser(null);
      setIsAuthenticated(false);
      return;
    }

    if (refreshToken) {
      try {
        await apiTrpcClient.authRouter.signOut.mutate({ refreshToken });
      } catch {
        /* best-effort revoke */
      }
    }

    setUser(null);
    setIsAuthenticated(false);
  }, [cancelDesktopGoogleLogin, clearRemoteSession, isMockAuth]);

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
    return () => setApiTokenGetter(async () => null);
  }, [getAccessToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the nonce deliberately retries synchronization with unchanged identity.
  useEffect(() => {
    if (isLoading) return;
    const generation = ++remoteGenerationRef.current;
    let disposed = false;
    const current = () => !disposed && generation === remoteGenerationRef.current;
    setRemoteSessionStatus('syncing');
    setBoundAccountSubject(null);
    void (async () => {
      await syncDesktopRemoteSession(null, null);
      if (!current()) return;
      await trpcClient.userSettingsRouter.syncActiveAccount.mutate({ userId: null, clientRevision: nextRemoteSessionRevision() });
      if (!current()) return;
      if (!isAuthenticated || isMockAuth) {
        await trpcClient.userSettingsRouter.syncActiveAccount.mutate({
          userId: null,
          clientRevision: nextRemoteSessionRevision(),
        });
        if (current()) setRemoteSessionStatus('disconnected');
        return;
      }
      const accessToken = await getAccessToken();
      if (!current()) return;
      if (!accessToken) {
        setRemoteSessionStatus('error');
        return;
      }
      const profile = await apiTrpcClient.userRouter.getMyProfile.query();
      if (!current()) return;
      await trpcClient.userSettingsRouter.syncActiveAccount.mutate({
        userId: profile.id,
        displayName: profile.displayName ?? null,
        clientRevision: nextRemoteSessionRevision(),
      });
      if (!current()) return;
      setBoundAccountSubject(sessionRef.current?.user.sub ?? null);
      if (!remoteTenantId) {
        setRemoteSessionStatus('disconnected');
        return;
      }
      const result = await syncDesktopRemoteSession(accessToken, remoteTenantId);
      if (current()) setRemoteSessionStatus(result.ready ? 'ready' : 'error');
    })().catch(() => {
      if (current()) setRemoteSessionStatus('error');
    });
    return () => {
      disposed = true;
      remoteGenerationRef.current += 1;
    };
  }, [isAuthenticated, isLoading, isMockAuth, getAccessToken, remoteTenantId, remoteSyncNonce]);

  useEffect(() => {
    const checkTenant = () => {
      const next = readActiveRemoteTenant();
      if (next !== remoteTenantId) {
        cancelDesktopGoogleLogin();
        void clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
        setRemoteTenantId(next);
      }
    };
    const checkStorage = (event: StorageEvent) => {
      checkTenant();
      if (event.key === 'lilka:api-auth-session' || event.key === null) {
        cancelDesktopGoogleLogin();
        authGenerationRef.current += 1;
        refreshPromiseRef.current = null;
        void clearRemoteSession().catch(() => setRemoteSessionStatus('error'));
        const next = readStoredApiAuthSession();
        sessionRef.current = next;
        setUser(next?.user ?? null);
        setIsAuthenticated(!!next);
        retryRemoteSession();
      }
    };
    window.addEventListener('storage', checkStorage);
    window.addEventListener('lilka:remote-tenant-changed', checkTenant);
    const interval = window.setInterval(checkTenant, 1_000);
    return () => {
      window.removeEventListener('storage', checkStorage);
      window.removeEventListener('lilka:remote-tenant-changed', checkTenant);
      window.clearInterval(interval);
    };
  }, [cancelDesktopGoogleLogin, clearRemoteSession, retryRemoteSession, remoteTenantId]);

  useEffect(() => {
    if (!isAuthenticated || isMockAuth) return;
    const interval = window.setInterval(() => {
      const session = sessionRef.current;
      if (session && isAccessTokenExpired(session)) void getAccessToken();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [getAccessToken, isAuthenticated, isMockAuth]);

  useEffect(() => {
    if (isLoading) return;
    const requestedSubject = user && 'sub' in user ? user.sub : null;
    if (isAuthenticated && !isMockAuth && boundAccountSubject !== requestedSubject) return;
    let disposed = false;
    const generation = authGenerationRef.current;
    const subject = user && 'sub' in user ? user.sub : null;
    const current = () => !disposed && generation === authGenerationRef.current && (sessionRef.current?.user.sub ?? null) === subject;
    const assertCurrent = () => {
      if (!current()) throw new Error('PREFERENCE_SESSION_CHANGED');
    };
    const captureLocal = async (principal: string) => {
      assertCurrent();
      const settings = await trpcClient.userSettingsRouter.queryUserSettings.query();
      assertCurrent();
      const notifications = await trpcClient.notificationRouter.getPreferences.query().catch(() => null);
      assertCurrent();
      writeLocalPreferenceSnapshot(principal, {
        defaultTemperature: settings.defaultTemperature ?? null,
        defaultTopP: settings.defaultTopP,
        defaultPresencePenalty: settings.defaultPresencePenalty,
        defaultFrequencyPenalty: settings.defaultFrequencyPenalty,
        defaultTimeout: settings.defaultTimeout,
        contextWindowCapTokens: settings.contextWindowCapTokens,
        transcriptionLanguage: settings.transcriptionLanguage,
        ...(notifications
          ? {
              notifications: {
                taskCompleted: notifications.taskCompleted,
                taskFailed: notifications.taskFailed,
                triggerFailed: notifications.triggerFailed,
                agentMessage: notifications.agentMessage,
                conversationReply: notifications.conversationReply,
                needsAttention: notifications.needsAttention,
                evalProposal: notifications.evalProposal,
                autoApplyEvalPolicy: notifications.autoApplyEvalPolicy,
                agencyCompleted: notifications.agencyCompleted,
                agencyFailed: notifications.agencyFailed,
              },
            }
          : {}),
      });
      return settings;
    };
    const applyLocal = async (snapshot: LocalPreferenceSnapshot) => {
      assertCurrent();
      const settings = await trpcClient.userSettingsRouter.queryUserSettings.query();
      assertCurrent();
      await trpcClient.userSettingsRouter.updateUserSettings.mutate({
        id: settings.id,
        defaultTemperature: snapshot.defaultTemperature ?? null,
        defaultTopP: snapshot.defaultTopP ?? undefined,
        defaultPresencePenalty: snapshot.defaultPresencePenalty ?? undefined,
        defaultFrequencyPenalty: snapshot.defaultFrequencyPenalty ?? undefined,
        defaultTimeout: snapshot.defaultTimeout,
        contextWindowCapTokens: snapshot.contextWindowCapTokens,
        transcriptionLanguage: snapshot.transcriptionLanguage,
      });
      assertCurrent();
      if (snapshot.notifications) await trpcClient.notificationRouter.updatePreferences.mutate(snapshot.notifications);
    };
    if (!isAuthenticated || isMockAuth) {
      preferencesRevisionRef.current = 0;
      if (preferencePrincipalRef.current !== 'offline') {
        const previous = preferencePrincipalRef.current;
        void captureLocal(previous)
          .then(async () => {
            assertCurrent();
            const offline = readLocalPreferenceSnapshot('offline');
            if (offline) await applyLocal(offline);
            assertCurrent();
            preferencePrincipalRef.current = 'offline';
          })
          .catch(() => undefined);
      }
      return () => {
        disposed = true;
      };
    }
    const applyRemotePreferences = async (remote: Awaited<ReturnType<typeof apiTrpcClient.userRouter.getPreferences.query>>) => {
      assertCurrent();
      preferencesRevisionRef.current = remote.revision;
      const local = await trpcClient.userSettingsRouter.saveRemotePreferences.mutate({
        defaultTemperature: remote.defaultTemperature,
        defaultTopP: remote.defaultTopP,
        defaultPresencePenalty: remote.defaultPresencePenalty,
        defaultFrequencyPenalty: remote.defaultFrequencyPenalty,
        defaultTimeout: remote.defaultTimeout,
      });
      assertCurrent();
      const extras = remote.preferences as Pick<LocalPreferenceSnapshot, 'contextWindowCapTokens' | 'transcriptionLanguage' | 'notifications'> | null;
      if (extras) {
        await trpcClient.userSettingsRouter.updateUserSettings.mutate({
          id: local.id,
          contextWindowCapTokens: extras.contextWindowCapTokens ?? null,
          transcriptionLanguage: extras.transcriptionLanguage ?? null,
        });
        assertCurrent();
        if (extras.notifications) await trpcClient.notificationRouter.updatePreferences.mutate(extras.notifications);
      }
    };
    const pullPreferences = async () => {
      assertCurrent();
      const remote = await apiTrpcClient.userRouter.getPreferences.query();
      assertCurrent();
      await applyRemotePreferences(remote);
    };
    const pushPreferences = async () => {
      assertCurrent();
      const local = await trpcClient.userSettingsRouter.queryUserSettings.query();
      assertCurrent();
      const notifications = await trpcClient.notificationRouter.getPreferences.query().catch(() => null);
      assertCurrent();
      const saved = await apiTrpcClient.userRouter.updatePreferences.mutate({
        expectedRevision: preferencesRevisionRef.current,
        defaultTemperature: local.defaultTemperature ?? undefined,
        defaultTopP: local.defaultTopP,
        defaultPresencePenalty: local.defaultPresencePenalty,
        defaultFrequencyPenalty: local.defaultFrequencyPenalty,
        defaultTimeout: local.defaultTimeout,
        preferences: {
          schemaVersion: 1,
          contextWindowCapTokens: local.contextWindowCapTokens,
          transcriptionLanguage: local.transcriptionLanguage,
          ...(notifications
            ? {
                notifications: {
                  taskCompleted: notifications.taskCompleted,
                  taskFailed: notifications.taskFailed,
                  triggerFailed: notifications.triggerFailed,
                  agentMessage: notifications.agentMessage,
                  conversationReply: notifications.conversationReply,
                  needsAttention: notifications.needsAttention,
                  evalProposal: notifications.evalProposal,
                  autoApplyEvalPolicy: notifications.autoApplyEvalPolicy,
                  agencyCompleted: notifications.agencyCompleted,
                  agencyFailed: notifications.agencyFailed,
                },
              }
            : {}),
        },
      });
      assertCurrent();
      preferencesRevisionRef.current = saved.revision;
    };
    const synchronize = (pull: boolean) => {
      if (!current()) return Promise.resolve();
      if (preferencesSyncPromiseRef.current) return preferencesSyncPromiseRef.current;
      const pending = (pull ? pullPreferences() : pushPreferences())
        .catch(async () => {
          if (current() && !pull) await pullPreferences();
        })
        .finally(() => {
          if (preferencesSyncPromiseRef.current === pending) preferencesSyncPromiseRef.current = null;
        });
      preferencesSyncPromiseRef.current = pending;
      return pending;
    };
    const initialization = (async () => {
      const profile = await apiTrpcClient.userRouter.getMyProfile.query();
      assertCurrent();
      if (preferencePrincipalRef.current !== profile.id) await captureLocal(preferencePrincipalRef.current);
      assertCurrent();
      preferencePrincipalRef.current = profile.id;
      const remote = await apiTrpcClient.userRouter.getPreferences.query();
      assertCurrent();
      if (remote.revision === 0 && remote.preferences === null) {
        preferencesRevisionRef.current = 0;
        await pushPreferences();
      } else {
        await applyRemotePreferences(remote);
      }
      assertCurrent();
      await captureLocal(profile.id);
    })()
      .catch(() => undefined)
      .finally(() => {
        if (preferencesSyncPromiseRef.current === initialization) preferencesSyncPromiseRef.current = null;
      });
    preferencesSyncPromiseRef.current = initialization;
    const interval = window.setInterval(() => {
      if (current()) void synchronize(false).catch(() => undefined);
    }, 30_000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      if (preferencesSyncPromiseRef.current === initialization) preferencesSyncPromiseRef.current = null;
    };
  }, [isAuthenticated, isLoading, isMockAuth, user, boundAccountSubject]);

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
      startDesktopGoogleLogin,
      cancelDesktopGoogleLogin,
      desktopSignInPending,
      desktopSignInUrl,
      mockLogin,
      mockSocialLogin,
      getAccessToken,
      remoteSessionStatus,
      remoteTenantId,
      selectRemoteTenant,
      retryRemoteSession,
    }),
    [
      isAuthenticated,
      isLoading,
      user,
      isAuthEnabled,
      isMockAuth,
      login,
      logout,
      completeGoogleLogin,
      startDesktopGoogleLogin,
      cancelDesktopGoogleLogin,
      desktopSignInPending,
      desktopSignInUrl,
      mockLogin,
      mockSocialLogin,
      getAccessToken,
      remoteSessionStatus,
      remoteTenantId,
      selectRemoteTenant,
      retryRemoteSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
