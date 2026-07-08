import { BrowserSessionsView } from '@/client/lilka/features/console/views/BrowserSessionsView';
import { HarnessSection } from '../../components/HarnessSection';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

export function ProjectBrowserSessionsSection() {
  const { projectId, project } = useActiveProject();

  return (
    <HarnessSection
      id="harness-browser"
      variant="panel"
      icon="Web"
      title="Sessões Browser"
      description="Sessões persistidas para automação via browse CLI. Neste projeto, novas sessões ficam vinculadas ao projeto por padrão."
    >
      <BrowserSessionsView embedded projectId={projectId} projectName={project?.name ?? undefined} />
    </HarnessSection>
  );
}
