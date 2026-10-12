import { type CSSProperties, lazy, type ReactNode, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { WorkspaceShellOrFrame } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { t as uiText } from '@/client/lilka/i18n';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { useActiveProject } from '../contexts/ActiveProjectContext';

const AgencyTaskHistoryModal = lazy(() =>
  import('@/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.js').then((module) => ({
    default: module.AgencyTaskHistoryModal,
  })),
);

const listStyle: CSSProperties = {
  padding: '6px 8px 10px',
  overflowY: 'auto',
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const footerStyle: CSSProperties = {
  flexShrink: 0,
  borderTop: '1px solid var(--lk-border)',
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  background: 'var(--lk-bg-2)',
};

const searchInputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  height: 32,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-md)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px 0 32px',
  fontSize: 12,
};

const rowStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '9px 11px',
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: 'transparent',
};

const rowActiveStyle: CSSProperties = {
  ...rowStyle,
  background: 'var(--lk-accent-soft)',
  boxShadow: 'inset 0 0 0 1px var(--lk-border)',
};

const rowTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.35,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const rowMetaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.3,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const emptyStateStyle: CSSProperties = {
  padding: '18px 14px',
  fontSize: 12,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  textAlign: 'center',
  overflowWrap: 'anywhere',
};

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  position: 'relative',
  background: 'var(--lk-bg)',
};

function taskLabel(input: string | null | undefined): string {
  const text = (input ?? '').trim();
  if (!text) return uiText('components.unnamed.54e5aa');
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

/**
 * Archived tasks view — same shape as the Conversations sidebar: a simple flat
 * list of archived tasks with the search input pinned to the bottom. Selecting a
 * task opens its history inline in the main pane.
 */
export function ArchivedTasksPanel({ sidebarHeader, embeddedInWorkShell = false }: { sidebarHeader?: ReactNode; embeddedInWorkShell?: boolean }) {
  const { projectId, scope } = useActiveProject();
  const { workLeftSidebarHidden } = useWorkspaceChrome();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState('');

  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({ projectId: (projectId ?? '') as UUID }, { enabled: Boolean(projectId), staleTime: 10_000 });

  const agencyNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const agency of scope?.linkedAgencies ?? []) map.set(agency.id, agency.name);
    return map;
  }, [scope?.linkedAgencies]);

  const archivedTasks = useMemo(() => {
    const all = (tasksQuery.data ?? []).filter((task) => Boolean(task.archivedAt));
    const term = query.trim().toLowerCase();
    const filtered = term
      ? all.filter((task) => {
          const agencyName = task.agencyId ? (agencyNameById.get(task.agencyId) ?? '') : '';
          return `${task.input ?? ''} ${agencyName}`.toLowerCase().includes(term);
        })
      : all;
    return filtered.slice().sort((a, b) => new Date(b.archivedAt ?? b.createdAt).getTime() - new Date(a.archivedAt ?? a.createdAt).getTime());
  }, [tasksQuery.data, query, agencyNameById]);

  const activeTaskId = searchParams.get('task');
  const activeTask = archivedTasks.find((task) => task.id === activeTaskId) ?? null;
  const activeAgencyName = activeTask?.agencyId
    ? (agencyNameById.get(activeTask.agencyId) ?? uiText('projects.agency.3a0889'))
    : uiText('projects.agency.3a0889');

  const selectTask = (taskId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('view', 'archived');
    next.set('archive', 'tasks');
    next.set('task', taskId);
    next.delete('conversation');
    setSearchParams(next, { replace: false });
  };

  const closeTask = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: false });
  };

  return (
    <WorkspaceShellOrFrame embedded={embeddedInWorkShell}>
      <div data-work-surface="archived-tasks" style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
        {!workLeftSidebarHidden ? (
          <WorkspaceSidebar title={uiText('ui.archived.tasks.8c1dfd')} ariaLabel={uiText('components.archived.40f199')} minWidth={280} hideHeader>
            {sidebarHeader ? <div style={{ flexShrink: 0 }}>{sidebarHeader}</div> : null}
            <div style={listStyle} aria-live="polite" role="listbox" aria-label={uiText('components.archived.40f199')}>
              {tasksQuery.isLoading ? (
                <div style={{ padding: 16 }} role="status">
                  <InlineStatus icon="Refresh" compact>
                    {uiText('components.loading.9e0a40')}
                  </InlineStatus>
                </div>
              ) : archivedTasks.length === 0 ? (
                <div style={emptyStateStyle} role="status">
                  {query ? uiText('code.no.results.44deb7') : uiText('task-workflow.no.tasks.available.515ca8')}
                </div>
              ) : (
                archivedTasks.map((task) => {
                  const isActive = task.id === activeTaskId;
                  const agencyName = task.agencyId ? agencyNameById.get(task.agencyId) : undefined;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      style={isActive ? rowActiveStyle : rowStyle}
                      onClick={() => selectTask(task.id)}
                    >
                      <span style={rowTitleStyle}>{taskLabel(task.input)}</span>
                      {agencyName ? <span style={rowMetaStyle}>{agencyName}</span> : null}
                    </button>
                  );
                })
              )}
            </div>
            <div style={footerStyle}>
              <div style={{ position: 'relative' }}>
                <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={uiText('chat.search.by.title.or.target.315307')}
                  aria-label={uiText('chat.search.by.title.or.target.315307')}
                  style={searchInputStyle}
                />
              </div>
            </div>
          </WorkspaceSidebar>
        ) : null}

        <main data-work-main style={mainStyle} aria-label={uiText('components.archived.40f199')}>
          {activeTask?.agencyId ? (
            <Suspense fallback={null}>
              <AgencyTaskHistoryModal
                isOpen
                inline
                archivedView
                agencyId={activeTask.agencyId}
                agencyName={activeAgencyName}
                taskId={activeTask.id}
                taskLabel={taskLabel(activeTask.input)}
                projectId={projectId}
                onClose={closeTask}
              />
            </Suspense>
          ) : (
            <EmptyState
              icon="Archive"
              title={uiText('components.archived.40f199')}
              description={uiText('task-workflow.no.tasks.available.515ca8')}
              density="fill"
              role="status"
            />
          )}
        </main>
      </div>
    </WorkspaceShellOrFrame>
  );
}
