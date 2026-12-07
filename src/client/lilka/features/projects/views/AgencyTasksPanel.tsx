import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { mapTaskStatus, type TaskLike, taskLabel, toShortId, toStartedLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { AgencyKanbanProvider } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t } from '@/client/lilka/i18n';
import { WORK_NEW_AGENCY_TASK_EVENT } from '@/client/lilka/lib/events';
import { projectAgenciesPath, projectWorkspacePath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './AgencyTasksPanel.module.css';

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
    <Stack
      data-work-surface="agency"
      aria-label={t('work.agencyTasks')}
      as="section" className={styles.workSurface}
    >
      <div className={styles.listScroll}>
        {query && agencies.length > 0 && agencies.every((agency) => matches[agency.id] === false) ? (
          <p role="status" className={styles.statusText}>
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
          <p role="status" className={styles.statusText}>
            {t('work.noAgencies')}
          </p>
        ) : null}
      </div>
      <Inline
        gap={4} padding={8} align="center" className={styles.footer}
      >
        <div className={styles.searchWrap}>
          <Icon
            name="Search"
            size="sm"
            className={styles.searchIcon}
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
            style={{
              ...inputStyle,
              height: 28,
              minHeight: 28,
              padding: '0 8px 0 24px',
              fontSize: 11.5,
              fontFamily: 'var(--lk-ff-mono)',
              borderRadius: 6,
            }}
          />
        </div>
      </Inline>
    </Stack>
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
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(true);
  useEffect(() => {
    if (query) setExpanded(true);
  }, [query]);
  const kanban = useAgencyKanban(agencyId, {
    projectId,
    // One SSE pair per agency exhausts HTTP/1 connections and blocks lazy views.
    // The list polls; task details and the selected workflow own live streams.
    subscribeToVisibleTasks: false,
  });
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('agency') === agencyId ? params.get('task') : null;
  const isViewingThisAgency = params.get('view') === 'agencies' && params.get('agency') === agencyId;
  useEffect(() => {
    if (creating || selectedId) setExpanded(true);
  }, [creating, selectedId]);
  const utils = trpc.useUtils();
  const filter = { projectId, agencyId };
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery(filter, { refetchInterval: expanded ? 10_000 : false });
  // biome-ignore lint/correctness/useExhaustiveDependencies: live agency updates refresh the project-filtered list.
  useEffect(() => {
    void utils.taskRouter.queryTasks.invalidate({ projectId, agencyId });
  }, [kanban.tasks, utils, projectId, agencyId]);
  // Agency queries are shared across projects; only expose this project's tasks.
  const tasks = ((tasksQuery.data ?? []) as unknown as TaskLike[]).filter((task) => task.projectId === projectId && task.agencyId === agencyId);
  const selectedTask = tasks.find((task) => task.id === selectedId);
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
      <div
        className={styles.agencyCard}
        hidden={!!query && !hasMatches && !creating && !tasksQuery.isLoading && !tasksQuery.error}
      >
        <div className={styles.agencyHeader}>
          <button
            type="button"
            aria-label={agencyName}
            aria-expanded={showExpanded}
            aria-controls={`agency-tasks-${agencyId}`}
            onClick={() => setExpanded((value) => !value)}
            className={styles.agencyToggle}
          >
            <Icon name={showExpanded ? 'Chev' : 'ChevR'} size="sm" />
            <Icon name="Agency" size="sm" className={styles.agencyIcon} />
            <Text as="strong" size={12} className={styles.agencyName}>
              {agencyName}
            </Text>
            <Text as="span" size={10} tone="muted" className={styles.taskCount}>
              {visibleTasks.length}
            </Text>
          </button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={t('work.newTaskForAgency', { name: agencyName })}
            title={t(creating ? 'work.taskList' : 'work.newTaskForAgency', {
              name: agencyName,
            })}
            onClick={() => onCreatingChange(!creating)}
          >
            <Icon name={creating ? 'X' : 'Plus'} size="sm" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('work.viewAgencyNamed', { name: agencyName })}
            title={t('work.viewAgencyNamed', { name: agencyName })}
            iconOnly
            aria-pressed={isViewingThisAgency}
            onClick={() => {
              if (isViewingThisAgency) {
                // Toggle the visualization closed: drop the agency view and return to the
                // normal work surface, clearing the agency/task selection it carried.
                const next = new URLSearchParams(params);
                next.delete('view');
                next.delete('agency');
                next.delete('task');
                navigate({ pathname: projectWorkspacePath(projectId, 'work'), search: next.toString() });
                return;
              }
              navigate(projectAgenciesPath(projectId, agencyId));
            }}
          >
            <Icon name={isViewingThisAgency ? 'EyeOff' : 'Eye'} size="sm" />
          </Button>
        </div>
        <div id={`agency-tasks-${agencyId}`} hidden={!showExpanded} className={styles.agencyBody}>
          {tasksQuery.error ? <p role="alert">{tasksQuery.error.message}</p> : null}
          {creating ? (
            <AgencyTaskCreateForm agencyId={agencyId} projectId={projectId} compact sidebarDock onCreated={handleCreated} />
          ) : (
            <>
              {tasksQuery.isLoading ? <p role="status">{t('ui.loading.efa64f')}</p> : null}
              <Stack
                as="ul" gap={6} padding={0} className={styles.taskList}
              >
                {visibleTasks.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      className={`lk-agency-task-row ${styles.taskRow}`}
                      data-task-id={task.id}
                      data-selected={selectedId === task.id}
                      aria-label={taskLabel(task, agencyName)}
                      aria-current={selectedId === task.id ? 'true' : undefined}
                      title={task.input?.trim() || agencyName}
                      onClick={() => selectTask(task.id)}
                    >
                      <span className={styles.taskLabel}>
                        {taskLabel(task, agencyName)}
                      </span>
                      <span className={styles.taskMeta}>
                        <StatusChip status={mapTaskStatus(task.status)} />
                        <span className={styles.taskStarted}>
                          {toStartedLabel(task.createdAt)}
                        </span>
                        <Text as="span" size={10} className={styles.taskId}>
                          {toShortId(task.id)}
                        </Text>
                      </span>
                    </button>
                  </li>
                ))}
              </Stack>
            </>
          )}
        </div>
      </div>
      {selectedId ? (
        <Suspense fallback={<p role="status">{t('ui.loading.efa64f')}</p>}>
          <TaskHistory
            key={selectedId}
            isOpen
            inline
            agencyId={agencyId}
            agencyName={agencyName}
            taskId={selectedId}
            taskLabel={selectedTask ? taskLabel(selectedTask, agencyName) : undefined}
            projectId={projectId}
            onClose={() => selectTask(null)}
          />
        </Suspense>
      ) : null}
    </AgencyKanbanProvider>
  );
}
