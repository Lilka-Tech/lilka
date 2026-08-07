import { BrowserSessionsView } from '@/client/lilka/features/console/views/BrowserSessionsView';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

/**
 * Inner content for the Browser harness section.
 * Renders BrowserSessionsView directly — HarnessContentShell provides the outer card/header.
 */
export function HarnessBrowserContent() {
  const { projectId, project } = useActiveProject();

  return <BrowserSessionsView embedded projectId={projectId} projectName={project?.name ?? undefined} />;
}
