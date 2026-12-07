import { useNavigate } from 'react-router-dom';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { projectWorkspacePath } from '@/client/lilka/lib/routes';
import { trpc } from '@/client/lilka/service';
import styles from './GlobalWorkspaceNotice.module.css';

export interface GlobalWorkspaceNoticeProps {
  surface: 'chat' | 'code';
}

export function GlobalWorkspaceNotice({ surface: _surface }: GlobalWorkspaceNoticeProps) {
  const navigate = useNavigate();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];

  return (
    <Text as="div" size={12} tone="secondary" className={styles.banner} role="note">
      <span>{uiText('components.work.without.a.project.conversations.and.memories.will.not.142746')}</span>
      {projects.length > 0 && (
        <label className={styles.projectLabel}>
          <span>{uiText('components.open.in.project.d197af')}</span>
          <select
            className="lk-select lk-control-compact"
            defaultValue=""
            aria-label={uiText('components.open.surface.in.project.725034')}
            onChange={(event) => {
              const projectId = event.target.value;
              if (!projectId) return;
              navigate(projectWorkspacePath(projectId, 'work'));
              event.target.value = '';
            }}
          >
            <option value="">{uiText('components.select.0f0431')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </Text>
  );
}
