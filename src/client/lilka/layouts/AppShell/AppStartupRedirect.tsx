import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { hasAnyConfiguredProvider, isProviderSetupRoute } from '@/client/lilka/features/account/provider-setup';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { trpc } from '@/client/lilka/service';

function isPublicRoute(pathname: string): boolean {
  return pathname === '/login' || pathname.startsWith('/share/');
}

/** Local work is available without an account; only provider setup is required for inference. */
export function AppStartupRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoading: authLoading } = useAuth();
  const publicRoute = isPublicRoute(location.pathname);

  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, {
    enabled: !authLoading && !publicRoute,
  });

  useEffect(() => {
    if (authLoading || publicRoute) return;

    if (providersQuery.isLoading || providersQuery.isFetching) return;
    if (providersQuery.isError) return;

    const providers = providersQuery.data ?? [];
    if (hasAnyConfiguredProvider(providers)) return;
    if (isProviderSetupRoute(location.pathname, location.search)) return;
    // Home owns the inline provider card; do not redirect away from it.
    if (location.pathname === '/') return;
    if (location.pathname === '/projects' && new URLSearchParams(location.search).get('view') === 'home') return;

    navigate(projectsHubPath('console', 'providers'), { replace: true });
  }, [
    authLoading,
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
