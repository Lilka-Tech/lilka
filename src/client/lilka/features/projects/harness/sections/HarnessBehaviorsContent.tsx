import { HookExecutionInspection, ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

/** Project lifecycle configuration. The historical Behavior surface no longer participates in UI authority. */
export function HarnessBehaviorsContent() {
  const { projectId } = useActiveProject();
  if (!projectId) return null;
  return (
    <div data-project-hooks style={{ display: 'grid', gap: 20, padding: 20, overflow: 'auto' }}>
      <ScopedHookConfiguration owner={{ type: 'project', id: projectId }} inheritedScopes={['user']} />
      <HookExecutionInspection projectId={projectId} />
    </div>
  );
}
