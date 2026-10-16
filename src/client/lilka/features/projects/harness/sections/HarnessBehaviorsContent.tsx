import { Link } from 'react-router-dom';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { t as uiText } from '@/client/lilka/i18n';
import { DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS } from '@/server/shared/hooks/project-system-one-settings.schema';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

/** Project lifecycle configuration. The historical Behavior surface no longer participates in UI authority. */
export function HarnessBehaviorsContent() {
  const { projectId, project } = useActiveProject();
  if (!projectId) return null;
  const systemOneEnabled = project?.systemOneSettings?.enabled ?? DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS.enabled;
  return (
    <div data-project-hooks style={{ display: 'grid', gap: 20, padding: 20, overflow: 'auto' }}>
      {!systemOneEnabled ? (
        <div
          role="status"
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 10,
            background: 'var(--lk-panel)',
            padding: '12px 14px',
            fontSize: 12.5,
            lineHeight: '20px',
            color: 'var(--lk-fg-2)',
          }}
        >
          {uiText('projects.harness.systemOne.banner.disabled')}{' '}
          <Link to={`/projects/${projectId}/harness/settings/system-one`}>{uiText('projects.harness.systemOne.section.label')}</Link>
        </div>
      ) : null}
      <ScopedHookConfiguration owner={{ type: 'project', id: projectId }} inheritedScopes={['user']} />
    </div>
  );
}
