import { useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ProjectForm, type ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { Stagger } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { ProjectActionsMenu } from '@/client/lilka/features/projects/components/ProjectActionsMenu';
import { t as uiText } from '@/client/lilka/i18n';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';

export interface ProjectsSidebarProps {
  projects: ProjectListItemResponse[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onNewProject: (values: ProjectFormValues) => void;
}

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
          <Icon name="Plus" size="sm" /> {uiText('chat.new.project.77aee6')}
        </Button>
      </div>

      {/* Search input */}
      <div style={{ padding: '0 10px', marginBottom: 6 }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={uiText('chat.search.projects.d6ee1b')}
            style={{ ...inputStyle, paddingLeft: 28 }}
            aria-label={uiText('chat.search.projects.6edafa')}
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
        <Stagger>
          {filtered.map((project) => (
            <div key={project.id} style={{ position: 'relative', display: 'flex', alignItems: 'center', minWidth: 0 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <EntityListItem
                  fallbackIcon="FolderOpen"
                  showAvatar={false}
                  name={project.name}
                  active={project.id === activeProjectId}
                  onClick={() => onSelectProject(project.id)}
                />
              </div>
              <div style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)' }}>
                <ProjectActionsMenu
                  project={{
                    id: project.id,
                    name: project.name,
                    emoji: project.emoji,
                    description: project.description,
                    localFolderPath: project.localFolderPath,
                    recordingsTtlDays: project.recordingsTtlDays,
                  }}
                />
              </div>
            </div>
          ))}
        </Stagger>

        {filtered.length === 0 && (
          <EmptyState
            icon="FolderOpen"
            density="inline"
            title={query ? uiText('chat.no.projects.match.your.search.969bcf') : uiText('chat.use.new.project.to.create.your.first.project.a56c07')}
            role="status"
          />
        )}
      </div>
    </div>
  );
}
