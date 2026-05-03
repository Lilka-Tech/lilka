import { type CSSProperties, useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ProjectForm, type ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/response-dtos/project.response-dto';

export interface ProjectsSidebarProps {
  projects: ProjectListItemResponse[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onNewProject: (values: ProjectFormValues) => void;
}

const projectItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 8px',
  borderRadius: 6,
  cursor: 'pointer',
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
  border: 'none',
  width: '100%',
  textAlign: 'left',
  transition: 'background 0.12s, color 0.12s',
};

const projectItemDefaultStyle: CSSProperties = {
  ...projectItemStyle,
  background: 'transparent',
  color: 'var(--lk-fg)',
};

const projectItemActiveStyle: CSSProperties = {
  ...projectItemStyle,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const emojiStyle: CSSProperties = {
  fontSize: 14,
  lineHeight: 1,
  flexShrink: 0,
  width: 20,
  textAlign: 'center',
};

const nameStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/**
 * ProjectsSidebar — organism that displays a searchable, sorted list of
 * projects with a "Novo projeto" button.
 *
 * Mirrors the layout conventions of `ChatSidebar`.
 *
 * Requirements: 7.1, 7.2, 7.4, 7.5, 7.6
 */
export function ProjectsSidebar({ projects, activeProjectId, onSelectProject, onNewProject }: ProjectsSidebarProps) {
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);

  const sorted = useMemo(() => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((p) => p.name.toLowerCase().includes(q));
  }, [sorted, query]);

  const handleNewProject = useCallback(() => {
    setShowForm(true);
  }, []);

  const handleFormSubmit = useCallback(
    (values: ProjectFormValues) => {
      onNewProject(values);
      setShowForm(false);
    },
    [onNewProject],
  );

  const handleFormCancel = useCallback(() => {
    setShowForm(false);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {/* New project button */}
      <div style={{ padding: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
        <Button variant="primary" size="sm" onClick={handleNewProject} style={{ width: '100%', justifyContent: 'center' }}>
          <Icon name="Plus" size="sm" /> Novo projeto
        </Button>
      </div>

      {/* Search input */}
      <div style={{ padding: '0 10px', marginBottom: 6 }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar projetos…"
            style={{ ...inputStyle, paddingLeft: 28 }}
            aria-label="Buscar projetos"
          />
        </div>
      </div>

      {/* Project form overlay */}
      {showForm && (
        <div style={{ padding: '0 10px', marginBottom: 8 }}>
          <div
            style={{
              background: 'var(--lk-bg)',
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: 12,
            }}
          >
            <ProjectForm onSubmit={handleFormSubmit} onCancel={handleFormCancel} />
          </div>
        </div>
      )}

      {/* Project list */}
      <div style={{ padding: '6px 8px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {filtered.map((project) => {
          const isActive = project.id === activeProjectId;
          return (
            <button
              key={project.id}
              type="button"
              onClick={() => onSelectProject(project.id)}
              style={isActive ? projectItemActiveStyle : projectItemDefaultStyle}
              aria-current={isActive ? 'true' : undefined}
              title={project.name}
            >
              <span style={emojiStyle}>{project.emoji || '📁'}</span>
              <span style={nameStyle}>{project.name}</span>
            </button>
          );
        })}

        {filtered.length === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhum projeto encontrado.' : 'Nenhum projeto ainda.'}
          </div>
        )}
      </div>
    </div>
  );
}
