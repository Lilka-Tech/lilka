import type { Auth0Client, User } from '@auth0/auth0-spa-js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { type MockAuthProvider, type MockUser, mockUserForProvider, readMockUser, saveMockUser } from '../features/account/account-session';
import { env } from '../lib/env';
import { setApiTokenGetter } from '../service';

interface AuthContextValue {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: User | MockUser | null;
  isAuthEnabled: boolean;
  isMockAuth: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  mockLogin: (input: { email: string; name: string }) => void;
  mockSocialLogin: (provider: Exclude<MockAuthProvider, 'email'>) => void;
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const AUTH0_DOMAIN = env.VITE_AUTH0_DOMAIN;
const AUTH0_CLIENT_ID = env.VITE_AUTH0_CLIENT_ID;
const AUTH0_AUDIENCE = env.VITE_AUTH0_AUDIENCE;

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [client, setClient] = useState<Auth0Client | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<User | MockUser | null>(null);

  const isAuthEnabled = Boolean(AUTH0_DOMAIN && AUTH0_CLIENT_ID);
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

    const init = async () => {
      if (!AUTH0_DOMAIN || !AUTH0_CLIENT_ID) {
        setIsLoading(false);
        return;
      }
      // Import dinâmico: só carrega @auth0/auth0-spa-js quando o auth real está
      // habilitado, evitando inchar o bundle inicial (mock auth é o caminho comum em dev).
      const { createAuth0Client } = await import('@auth0/auth0-spa-js');
      const auth0 = await createAuth0Client({
        domain: AUTH0_DOMAIN,
        clientId: AUTH0_CLIENT_ID,
        authorizationParams: AUTH0_AUDIENCE ? { audience: AUTH0_AUDIENCE } : undefined,
      });
      setClient(auth0);

      const authenticated = await auth0.isAuthenticated();
      if (authenticated) {
        const auth0User = await auth0.getUser();
        if (auth0User?.sub && auth0User.email && auth0User.name) {
          setUser(auth0User);
          setIsAuthenticated(true);
        }
      }
      setIsLoading(false);
    };

    init();
  }, [isAuthEnabled]);

  const applyMockUser = useCallback((next: MockUser) => {
    saveMockUser(next);
    setUser(next);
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
    if (!client) return;
    await client.loginWithPopup();

    const auth0User = await client.getUser();
    if (auth0User?.sub && auth0User.email && auth0User.name) {
      setUser(auth0User);
      setIsAuthenticated(true);
    }
  }, [client]);

  const logout = useCallback(async () => {
    if (isMockAuth) {
      saveMockUser(null);
      setUser(null);
      setIsAuthenticated(false);
      return;
    }

    if (!client) return;
    await client.logout({ openUrl: false });
    setUser(null);
    setIsAuthenticated(false);
  }, [client, isMockAuth]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!client) return null;
    try {
      return await client.getTokenSilently();
    } catch {
      return null;
    }
  }, [client]);

  useEffect(() => {
    setApiTokenGetter(getAccessToken);
  }, [getAccessToken]);

  const value = useMemo(
    () => ({
      isAuthenticated,
      isLoading,
      user,
      isAuthEnabled,
      isMockAuth,
      login,
      logout,
      mockLogin,
      mockSocialLogin,
      getAccessToken,
    }),
    [isAuthenticated, isLoading, user, isAuthEnabled, isMockAuth, login, logout, mockLogin, mockSocialLogin, getAccessToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
