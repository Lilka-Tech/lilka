import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { projectWorkspacePath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { trpc } from '@/client/lilka/service';

const bannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
  padding: '6px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  fontSize: 12,
  color: 'var(--lk-fg-2)',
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
  surface: 'chat' | 'code' | 'cowork';
}

export function GlobalWorkspaceNotice({ surface }: GlobalWorkspaceNoticeProps) {
  const navigate = useNavigate();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];

  return (
    <div style={bannerStyle} role="note">
      <span>Trabalho sem projeto — conversas e memórias não serão agrupadas em um harness de equipe.</span>
      {projects.length > 0 && (
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span>Abrir no projeto:</span>
          <select
            style={selectStyle}
            defaultValue=""
            aria-label="Abrir superfície no projeto"
            onChange={(event) => {
              const projectId = event.target.value;
              if (!projectId) return;
              navigate(projectWorkspacePath(projectId, surface));
              event.target.value = '';
            }}
          >
            <option value="">Selecionar…</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.emoji ? `${project.emoji} ` : ''}
                {project.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
