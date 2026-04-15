import { type Auth0Client, createAuth0Client, type User } from '@auth0/auth0-spa-js';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { trpc } from '../service';

interface AuthContextValue {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: User | null;
  isAuthEnabled: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// @ts-expect-error import.meta.env is provided by Vite at runtime
const AUTH0_DOMAIN = import.meta.env.VITE_AUTH0_DOMAIN as string | undefined;
// @ts-expect-error import.meta.env is provided by Vite at runtime
const AUTH0_CLIENT_ID = import.meta.env.VITE_AUTH0_CLIENT_ID as string | undefined;

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [client, setClient] = useState<Auth0Client | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);

  const isAuthEnabled = Boolean(AUTH0_DOMAIN && AUTH0_CLIENT_ID);

  const linkProfileMutation = trpc.userProfileRouter.linkProfile.useMutation();
  const unlinkProfileMutation = trpc.userProfileRouter.unlinkProfile.useMutation();

  useEffect(() => {
    if (!isAuthEnabled) {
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
      });
      setClient(auth0);

      const authenticated = await auth0.isAuthenticated();
      if (authenticated) {
        const auth0User = await auth0.getUser();
        if (auth0User?.sub && auth0User.email && auth0User.name) {
          setUser(auth0User);
          setIsAuthenticated(true);
          linkProfileMutation.mutate({
            auth0Id: auth0User.sub,
            email: auth0User.email,
            name: auth0User.name,
            avatarUrl: auth0User.picture ?? null,
          });
        }
      }
      setIsLoading(false);
    };

    init();
  }, [isAuthEnabled, linkProfileMutation]);

  const login = useCallback(async () => {
    if (!client) return;
    await client.loginWithPopup();

    const auth0User = await client.getUser();
    if (auth0User?.sub && auth0User.email && auth0User.name) {
      setUser(auth0User);
      setIsAuthenticated(true);
      linkProfileMutation.mutate({
        auth0Id: auth0User.sub,
        email: auth0User.email,
        name: auth0User.name,
        avatarUrl: auth0User.picture ?? null,
      });
    }
  }, [client, linkProfileMutation]);

  const logout = useCallback(async () => {
    if (!client) return;
    await client.logout({ openUrl: false });
    setUser(null);
    setIsAuthenticated(false);
    unlinkProfileMutation.mutate();
  }, [client, unlinkProfileMutation]);

  const value = useMemo(
    () => ({ isAuthenticated, isLoading, user, isAuthEnabled, login, logout }),
    [isAuthenticated, isLoading, user, isAuthEnabled, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
