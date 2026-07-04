import { type Auth0Client, createAuth0Client, type User } from '@auth0/auth0-spa-js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { readMockUser, saveMockUser, type MockUser } from '../features/account/account-session';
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
  mockLogin: (input: MockUser) => void;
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
  const [mockUser, setMockUser] = useState<MockUser | null>(() => readMockUser());

  const isAuthEnabled = Boolean(AUTH0_DOMAIN && AUTH0_CLIENT_ID);
  const isMockAuth = !isAuthEnabled;

  useEffect(() => {
    if (!isAuthEnabled) {
      if (mockUser) {
        setUser(mockUser);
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

  const mockLogin = useCallback((input: MockUser) => {
    if (!isMockAuth) return;
    saveMockUser(input);
    setMockUser(input);
    setUser(input);
    setIsAuthenticated(true);
  }, [isMockAuth]);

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
      setMockUser(null);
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
    () => ({ isAuthenticated, isLoading, user, isAuthEnabled, isMockAuth, login, logout, mockLogin, getAccessToken }),
    [isAuthenticated, isLoading, user, isAuthEnabled, isMockAuth, login, logout, mockLogin, getAccessToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
