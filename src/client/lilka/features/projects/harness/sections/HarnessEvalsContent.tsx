import { useSearchParams } from 'react-router-dom';
import { EvalsView } from '@/client/lilka/features/console/views/EvalsView';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { useProjectMembership } from '../../hooks/useProjectMembership';

/**
 * Inner content for the Evals harness section.
 * Renders EvalsView in embedded mode — HarnessContentShell provides the outer header.
 */
export function HarnessEvalsContent() {
  const [searchParams] = useSearchParams();
  const initialProposalId = searchParams.get('proposal');
  const { projectId, remoteId } = useActiveProject();
  const { isAdmin } = useProjectMembership(remoteId, Boolean(remoteId));

  // For non-shared projects (no remoteId), the local user is always the approver
  const isApprover = !remoteId || isAdmin;

  return <EvalsView embedded initialProposalId={initialProposalId} projectId={projectId} isApprover={isApprover} />;
}
