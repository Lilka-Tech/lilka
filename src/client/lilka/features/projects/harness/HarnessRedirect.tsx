import { Navigate, useParams } from 'react-router-dom';

/** Absolute destination avoids appending to a descendant Routes wildcard. */
export function HarnessRedirect({ to }: { to: string }) {
  const { projectId } = useParams<{ projectId: string }>();
  return <Navigate to={`/projects/${projectId}/harness/${to}`} replace />;
}
