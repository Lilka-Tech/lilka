import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';

/**
 * UX gate for the web harness (WHARN-02/03/04).
 *
 * Enforcement is server-side (AD-014): every harness router already calls
 * `membership.require`, so this guard is purely a presentational front door —
 * it never grants access the server would deny. It decides what the browser
 * shows based on the reused `useAuth()` and `useActiveProject()` signals:
 *
 *   - not authenticated        → redirect to the Lilka login (WHARN-02)
 *   - authenticated, isError   → 403 (server denied membership) (WHARN-03)
 *   - authenticated, not cloud → hidden/denied (no local FS on web) (WHARN-04)
 *   - authenticated + member + cloud → render the harness (WHARN-01/05)
 */
export const LOGIN_ROUTE = '/login';

export function WebHarnessAccessGuard({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const { isShared, remoteId, isError, isProjectLoading } = useActiveProject();

  if (isAuthLoading) return <div data-web-harness-guard="loading" />;

  if (!isAuthenticated) return <Navigate to={LOGIN_ROUTE} replace />;

  // Server rejected access (e.g. 403 from membership.require) — WHARN-03.
  if (isError) {
    return (
      <div data-web-harness-guard="forbidden" role="alert">
        403
      </div>
    );
  }

  if (isProjectLoading) return <div data-web-harness-guard="loading" />;

  // Not a Lilka Cloud project: the browser has no local filesystem, so a
  // purely local project is not accessible here — WHARN-04.
  if (!isShared || !remoteId) return <div data-web-harness-guard="hidden" />;

  return <div data-web-harness-guard="granted">{children}</div>;
}
