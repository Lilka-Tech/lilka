import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { NewProjectDialog } from './components/NewProjectDialog';
import { projectWorkspacePath, writeLastActiveProjectId } from './projectWorkspaceStorage';
import { projectSyncOrchestrator } from './sync/ProjectSyncOrchestrator';

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))',
  gap: 10,
  listStyle: 'none',
  margin: 0,
  padding: 0,
};

const itemStyle: CSSProperties = {
  width: '100%',
  minHeight: 136,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 14,
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  textAlign: 'left',
  transition: 'border-color 150ms ease-out, background 150ms ease-out, transform 150ms ease-out',
};

function relativeTime(dateString: string): string {
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return uiText('components.now.39a44d');
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

export function ProjectsListLayout() {
  const navigate = useNavigate();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { isAuthenticated, isLoading: authLoading, isAuthEnabled } = useAuth();
  const utils = trpc.useUtils();
  const importStartedRef = useRef(false);
  const { projects, isLoading, isError, error, refetch, create } = useProjects();
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    if (authLoading || !isAuthenticated || !isAuthEnabled || importStartedRef.current) return;
    importStartedRef.current = true;
    void projectSyncOrchestrator
      .importRemoteProjects()
      .then(() => utils.projectRouter.queryProjects.invalidate())
      .catch(() => {
        importStartedRef.current = false;
      });
  }, [authLoading, isAuthenticated, isAuthEnabled, utils.projectRouter]);

  const sortedProjects = useMemo(() => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()), [projects]);

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return sortedProjects.filter((project) => {
      if (!normalized) return true;
      return [project.name, project.description, project.localFolderPath].filter(Boolean).join(' ').toLowerCase().includes(normalized);
    });
  }, [query, sortedProjects]);

  const openProject = useCallback(
    (projectId: string) => {
      writeLastActiveProjectId(projectId);
      navigate(projectWorkspacePath(projectId, 'work'));
    },
    [navigate],
  );

  const handleNewProject = useCallback(
    (values: ProjectFormValues) => {
      create.mutate(values, {
        onSuccess: (created) => {
          const discovery = created.harnessDiscovery;
          showSuccess(
            discovery?.status === 'pending_review'
              ? uiText('projects.project.created.harness.detected.at.review.the.import.5991a1', { value0: discovery.harnessPath })
              : discovery?.status === 'invalid'
                ? uiText('projects.project.created.the.discovered.lilka.is.invalid.and.was.2089d9')
                : uiText('projects.project.created.16ba6c'),
          );
          setCreateOpen(false);
          if (discovery?.status === 'pending_review' || discovery?.status === 'invalid') {
            writeLastActiveProjectId(created.id);
            navigate(`${projectWorkspacePath(created.id, 'harness')}/settings/general`);
          } else openProject(created.id);
        },
        onError: (err) => showError(err.message ?? uiText('projects.failed.to.create.project.4674e3')),
      });
    },
    [create, openProject, showError, showSuccess, navigate],
  );

  return (
    <WorkspaceShell>
      <ContentShell
        breadcrumbs={[uiText('components.projects.2ae76d')]}
        title={uiText('components.projects.2ae76d')}
        icon="FolderOpen"
        headerActions={
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreateOpen(true)}>
            {uiText('chat.new.project.77aee6')}
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <label style={{ position: 'relative', width: 'min(360px, 100%)' }}>
            <span className="lk-sr-only">{uiText('chat.search.projects.6edafa')}</span>
            <Icon
              name="Search"
              size="sm"
              style={{
                position: 'absolute',
                top: 8,
                left: 9,
                color: 'var(--lk-fg-3)',
              }}
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={uiText('projects.search.projects.63db2a')}
              style={{
                width: '100%',
                height: 32,
                boxSizing: 'border-box',
                padding: '0 10px 0 30px',
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg)',
                color: 'var(--lk-fg)',
                fontFamily: 'var(--lk-ff)',
                fontSize: 12,
              }}
            />
          </label>

          {isLoading ? (
            <InlineStatus icon="Refresh">{uiText('projects.loading.projects.3a7212')}</InlineStatus>
          ) : isError ? (
            <EmptyState
              icon="Flag"
              title={uiText('projects.could.not.load.projects.99fa0f')}
              description={error?.message ?? uiText('projects.check.the.local.service.connection.and.try.loading.the.a159c2')}
              density="inline"
              tone="error"
              role="alert"
              actions={[
                {
                  label: uiText('projects.reload.projects.1014be'),
                  variant: 'primary',
                  onClick: () => void refetch(),
                },
              ]}
            />
          ) : filteredProjects.length === 0 ? (
            <EmptyState
              icon={projects.length === 0 ? 'FolderOpen' : 'Search'}
              title={projects.length === 0 ? uiText('projects.create.a.project.274ca7') : uiText('code.no.results.44deb7')}
              description={
                projects.length === 0
                  ? uiText('projects.group.agents.agencies.files.and.conversations.in.one.context.b7f62d')
                  : uiText('components.adjust.the.search.or.filter.b74aaf')
              }
              density="inline"
              role="note"
            />
          ) : (
            <ul style={gridStyle} aria-label={uiText('projects.project.list.4c9664')}>
              {filteredProjects.map((project) => (
                <li key={project.id}>
                  <button type="button" style={itemStyle} onClick={() => openProject(project.id)}>
                    <span style={{ minWidth: 0, width: '100%' }}>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 14,
                          fontWeight: 650,
                          lineHeight: 1.4,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {project.name || uiText('components.unnamed.54e5aa')}
                      </span>
                      <span
                        style={{
                          display: 'block',
                          marginTop: 2,
                          color: 'var(--lk-fg-3)',
                          fontSize: 12,
                          lineHeight: 1.4,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {project.description || project.localFolderPath || uiText('console.project.a29580')}
                      </span>
                    </span>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        color: 'var(--lk-fg-3)',
                        fontSize: 11,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {uiText('components.updated.bf6414')} {relativeTime(project.updatedAt)}
                      <Icon name="ChevR" size="sm" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}
        <ToastRenderer toast={toast} hideToast={hideToast} />
      </ContentShell>
    </WorkspaceShell>
  );
}
