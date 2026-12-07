import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { projectWorkspacePath } from '@/client/lilka/lib/routes';
import { trpc } from '@/client/lilka/service';

const bannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
  padding: '6px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  minWidth: 0,
};

const selectStyle: CSSProperties = {
  height: 28,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
  fontSize: 12,
  minWidth: 0,
  maxWidth: 220,
};

export interface GlobalWorkspaceNoticeProps {
  surface: 'chat' | 'code';
}

export function GlobalWorkspaceNotice({ surface: _surface }: GlobalWorkspaceNoticeProps) {
  const navigate = useNavigate();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];

  return (
    <Text as="div" size={12} tone="secondary" style={bannerStyle} role="note">
      <span>{uiText('components.work.without.a.project.conversations.and.memories.will.not.142746')}</span>
      {projects.length > 0 && (
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
