import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ActiveProjectProvider } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { HarnessLayout } from '@/client/lilka/features/projects/harness/HarnessLayout';
import { WebHarnessAccessGuard } from './WebHarnessAccessGuard';
import { WebHarnessProjectPicker } from './WebHarnessProjectPicker';

/**
 * Web harness routing (WHARN-05). Mirrors the harness view in the browser by
 * mounting the reused `HarnessLayout` under `ActiveProjectProvider` (which
 * derives `projectId` from the `:projectId` route param) and the
 * `WebHarnessAccessGuard` (UX gate; enforcement stays server-side, AD-014).
 *
 * Chat and the desktop home are intentionally absent here (WHARN-06) — this
 * router only exposes the project picker and the harness subtree.
 */
export function WebHarnessRoutes() {
  const navigate = useNavigate();

  return (
    <Routes>
      <Route path="/" element={<WebHarnessProjectPicker onSelect={(projectId) => navigate(`/${projectId}/harness`)} />} />
      <Route
        path="/:projectId/harness/*"
        element={
          <ActiveProjectProvider>
            <WebHarnessAccessGuard>
              <HarnessLayout />
            </WebHarnessAccessGuard>
          </ActiveProjectProvider>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
