import { HarnessSection } from '../../components/HarnessSection';
import { ProjectTeamPanel } from '../../components/ProjectTeamPanel';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

export function ProjectTeamSection() {
  const { isShared } = useActiveProject();

  return (
    <HarnessSection
      id="harness-team"
      icon="User"
      title="Equipe e sincronização"
      description={isShared ? 'Convites, sincronização e prévia do snapshot remoto.' : 'Publique o projeto para colaborar e sincronizar com a equipe.'}
    >
      <ProjectTeamPanel showJoinForm={false} hideHeader />
    </HarnessSection>
  );
}
