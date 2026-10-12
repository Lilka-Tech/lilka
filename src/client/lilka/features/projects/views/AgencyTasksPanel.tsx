import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { mapTaskStatus, type TaskLike, taskLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { AgencyKanbanProvider } from '@/client/lilka/hooks/AgencyKanbanContext';
import { isTaskArchived, useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t } from '@/client/lilka/i18n';
import { WORK_NEW_AGENCY_TASK_EVENT } from '@/client/lilka/lib/events';
import { trpc } from '@/client/lilka/service';

const TaskHistory = lazy(() =>
  import('../components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.js').then((module) => ({ default: module.AgencyTaskHistoryModal })),
);

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
}

export function AgencyTasksPanel() {
  const { scope } = useActiveProject();
  const [params] = useSearchParams();
  const [creatingAgencyId, setCreatingAgencyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<Record<string, boolean>>({});
  const query = normalizeSearch(search);
  const onMatchChange = useCallback((agencyId: string, hasMatches: boolean) => {
    setMatches((previous) => (previous[agencyId] === hasMatches ? previous : { ...previous, [agencyId]: hasMatches }));
  }, []);
  const agencies = scope?.linkedAgencies ?? [];
  const requestedAgency = params.get('agency');
  const defaultAgencyId = agencies.find((agency) => agency.id === requestedAgency)?.id ?? agencies[0]?.id;
  useEffect(() => {
    const create = () => {
      if (defaultAgencyId) setCreatingAgencyId(defaultAgencyId);
    };
    window.addEventListener(WORK_NEW_AGENCY_TASK_EVENT, create);
    return () => window.removeEventListener(WORK_NEW_AGENCY_TASK_EVENT, create);
  }, [defaultAgencyId]);
  if (!scope) return null;
  return (
    <section
      data-work-surface="agency"
      aria-label={t('work.agencyTasks')}
      style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}
    >
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {query && agencies.length > 0 && agencies.every((agency) => matches[agency.id] === false) ? (
          <p role="status" style={{ padding: 16 }}>
            {t('work.noMatchingTasks')}
          </p>
        ) : null}
        {agencies.map((agency) => (
          <AgencyTasksList
            key={`${scope.projectId}:${agency.id}`}
            agencyId={agency.id}
            agencyName={agency.name}
            projectId={scope.projectId}
            creating={creatingAgencyId === agency.id}
            query={query}
            onMatchChange={onMatchChange}
            onCreatingChange={(creating) => setCreatingAgencyId(creating ? agency.id : null)}
          />
        ))}
        {!agencies.length ? (
          <p role="status" style={{ padding: 16 }}>
            {t('work.noAgencies')}
          </p>
        ) : null}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: 8, flexShrink: 0, borderTop: '1px solid var(--lk-border)' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <Icon
            name="Search"
            size="sm"
            style={{ position: 'absolute', left: 7, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-4)', pointerEvents: 'none' }}
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setSearch('');
            }}
            placeholder={t('work.searchTasks')}
            aria-label={t('work.searchTasks')}
            style={{ ...inputStyle, height: 28, minHeight: 28, padding: '0 8px 0 24px', fontSize: 11.5, fontFamily: 'var(--lk-ff-mono)', borderRadius: 6 }}
          />
        </div>
        <Button
          variant="accent"
          size="sm"
          iconOnly
          style={{ background: 'var(--lk-accent)', color: 'var(--lk-on-accent, #fff)' }}
          title={t('work.newTask')}
          aria-label={t('work.newTask')}
          disabled={!defaultAgencyId}
          onClick={() => {
            if (defaultAgencyId) {
              setSearch('');
              setCreatingAgencyId(defaultAgencyId);
            }
          }}
        >
          <Icon name="Plus" size="sm" />
        </Button>
      </div>
    </section>
  );
}

function AgencyTasksList({
  agencyId,
  agencyName,
  projectId,
  creating,
  query,
  onMatchChange,
  onCreatingChange,
}: {
  agencyId: string;
  agencyName: string;
  projectId: string;
  creating: boolean;
  query: string;
  onMatchChange: (agencyId: string, hasMatches: boolean) => void;
  onCreatingChange: (creating: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  useEffect(() => {
    if (query) setExpanded(true);
  }, [query]);
  const kanban = useAgencyKanban(agencyId, { projectId, subscribeToVisibleTasks: expanded });
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('agency') === agencyId ? params.get('task') : null;
  useEffect(() => {
    if (creating || selectedId) setExpanded(true);
  }, [creating, selectedId]);
  const utils = trpc.useUtils();
  const filter = { projectId, agencyId };
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery(filter);
  // biome-ignore lint/correctness/useExhaustiveDependencies: live agency updates refresh the project-filtered list.
  useEffect(() => {
    void utils.taskRouter.queryTasks.invalidate({ projectId, agencyId });
  }, [kanban.tasks, utils, projectId, agencyId]);
  // Agency queries are shared across projects; only expose this project's tasks.
  const tasks = ((tasksQuery.data ?? []) as unknown as TaskLike[]).filter(
    (task) => task.projectId === projectId && task.agencyId === agencyId && !isTaskArchived(task),
  );
  const agencyMatches = normalizeSearch(agencyName).includes(query);
  const visibleTasks = tasks.filter((task) => agencyMatches || normalizeSearch(task.input ?? '').includes(query));
  const hasMatches = agencyMatches || visibleTasks.length > 0;
  const showExpanded = expanded;
  useEffect(() => {
    onMatchChange(agencyId, hasMatches || tasksQuery.isLoading || !!tasksQuery.error);
  }, [agencyId, hasMatches, tasksQuery.isLoading, tasksQuery.error, onMatchChange]);
  const selectTask = (taskId: string | null) => {
    const next = new URLSearchParams(params);
    next.set('agency', agencyId);
    if (taskId) next.set('task', taskId);
    else next.delete('task');
    setParams(next);
  };
  const handleCreated = (task: TaskLike, options?: { stayOnForm?: boolean }) => {
    void utils.taskRouter.queryTasks.invalidate(filter);
    if (options?.stayOnForm) return;
    onCreatingChange(false);
    selectTask(task.id);
  };
  return (
    <AgencyKanbanProvider value={kanban}>
      <div hidden={!!query && !hasMatches && !creating && !tasksQuery.isLoading && !tasksQuery.error}>
        <div style={{ padding: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            aria-label={agencyName}
            aria-expanded={showExpanded}
            aria-controls={`agency-tasks-${agencyId}`}
            onClick={() => setExpanded((value) => !value)}
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              border: 0,
              background: 'transparent',
              color: 'var(--lk-fg)',
              padding: 4,
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <Icon name={showExpanded ? 'Chev' : 'ChevR'} size="sm" />
            <strong>{agencyName}</strong>
            <span style={{ color: 'var(--lk-fg-3)' }}>{visibleTasks.length}</span>
          </button>
          <Button variant="ghost" aria-label={t('work.newTaskForAgency', { name: agencyName })} onClick={() => onCreatingChange(!creating)}>
            {t(creating ? 'work.taskList' : 'work.newTask')}
          </Button>
        </div>
        <div id={`agency-tasks-${agencyId}`} hidden={!showExpanded} style={{ padding: '0 8px 12px 28px' }}>
          {tasksQuery.error ? <p role="alert">{tasksQuery.error.message}</p> : null}
          {creating ? (
            <AgencyTaskCreateForm agencyId={agencyId} projectId={projectId} compact sidebarDock onCreated={handleCreated} />
          ) : (
            <>
              {tasksQuery.isLoading ? <p role="status">{t('ui.loading.efa64f')}</p> : null}
              {!tasksQuery.isLoading && !tasks.length ? <p role="status">{t('projects.no.tasks.in.this.project.a1b2d5')}</p> : null}
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {visibleTasks.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => selectTask(task.id)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        padding: 10,
                        textAlign: 'left',
                        background: 'var(--lk-bg-2)',
                        color: 'var(--lk-fg)',
                        border: '1px solid var(--lk-border)',
                        borderRadius: 8,
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {taskLabel(task, agencyName)}
                      </span>
                      <StatusChip status={mapTaskStatus(task.status)} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {selectedId ? (
        <Suspense fallback={<p role="status">{t('ui.loading.efa64f')}</p>}>
          <TaskHistory isOpen agencyId={agencyId} agencyName={kanban.agencyName} taskId={selectedId} projectId={projectId} onClose={() => selectTask(null)} />
        </Suspense>
      ) : null}
    </AgencyKanbanProvider>
  );
}
