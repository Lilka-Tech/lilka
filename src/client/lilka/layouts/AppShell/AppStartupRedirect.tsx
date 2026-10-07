import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { saveLoginReturnPath } from '@/client/lilka/features/account/login-return-path';
import { hasAnyConfiguredProvider, isProviderSetupRoute } from '@/client/lilka/features/account/provider-setup';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { trpc } from '@/client/lilka/service';

function isPublicRoute(pathname: string): boolean {
  return pathname === '/login' || pathname.startsWith('/share/');
}

/** Sends new sessions through login and provider setup before the main workspace. */
export function AppStartupRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const publicRoute = isPublicRoute(location.pathname);

  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, {
    enabled: !authLoading && isAuthenticated && !publicRoute,
  });

  useEffect(() => {
    if (authLoading || publicRoute) return;

    if (!isAuthenticated) {
      if (location.pathname !== '/login') {
        saveLoginReturnPath(`${location.pathname}${location.search}${location.hash}`);
        navigate('/login', { replace: true });
      }
      return;
    }

    if (providersQuery.isLoading || providersQuery.isFetching) return;
    if (providersQuery.isError) return;

    const providers = providersQuery.data ?? [];
    if (hasAnyConfiguredProvider(providers)) return;
    if (isProviderSetupRoute(location.pathname, location.search)) return;

    navigate(projectsHubPath('console', 'providers'), { replace: true });
  }, [
    authLoading,
    isAuthenticated,
    location.hash,
    location.pathname,
    location.search,
    navigate,
    providersQuery.data,
    providersQuery.isError,
    providersQuery.isFetching,
    providersQuery.isLoading,
    publicRoute,
  ]);

  return null;
}
