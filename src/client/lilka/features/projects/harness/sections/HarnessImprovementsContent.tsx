import { useSearchParams } from 'react-router-dom';
import { ImprovementsView } from '@/client/lilka/features/console/views/ImprovementsView';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { useProjectMembership } from '../../hooks/useProjectMembership';

/**
 * Inner content for the Improvements harness section.
 * Renders ImprovementsView in embedded mode — HarnessContentShell provides the outer header.
 */
export function HarnessImprovementsContent() {
  const [searchParams] = useSearchParams();
  const initialProposalId = searchParams.get('proposal');
  const { projectId, remoteId } = useActiveProject();
  const { isAdmin } = useProjectMembership(remoteId, Boolean(remoteId));

  // For non-shared projects (no remoteId), the local user is always the approver
  const isApprover = !remoteId || isAdmin;

  return <ImprovementsView embedded initialProposalId={initialProposalId} projectId={projectId} isApprover={isApprover} />;
}
