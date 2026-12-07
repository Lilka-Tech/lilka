import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { Grid } from '@/client/lilka/components/ui/layout';

/** Project lifecycle configuration uses deterministic guards and actions. */
export function HarnessBehaviorsContent() {
  const { projectId } = useActiveProject();
  if (!projectId) return null;
  return (
    <Grid data-project-hooks gap={20} padding={20} style={{ overflow: 'auto' }}>
      <ScopedHookConfiguration owner={{ type: 'project', id: projectId }} inheritedScopes={['user']} />
    </Grid>
  );
}
