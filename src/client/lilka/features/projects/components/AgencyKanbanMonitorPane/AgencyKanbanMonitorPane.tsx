import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { getStatusDotPresentation } from '@/client/lilka/components/molecules/StatusChip';
import { mapTaskStatus, type TaskLike, taskLabel, toShortId, toStartedLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { orderStationsFromEntry } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { AgencyKanbanProvider } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_AGENCY_TASK_EVENT } from '@/client/lilka/lib/events';
import { trpc } from '@/client/lilka/service';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import styles from './AgencyKanbanMonitorPane.module.css';

export interface AgencyKanbanMonitorPaneProps {
  agencyId: string;
  projectId: string;
  onSelectTask: (taskId: string, card: StepExecutionCardData) => void;
  initialTab?: 'stations' | 'tasks';
  initialCreateOpen?: boolean;
  createRequestKey?: number;
  active?: boolean;
  /** Hides the toolbar "+ New task" button when task creation lives next to the Line in the sidebar. */
  hideCreateButton?: boolean;
}

type MonitorTab = 'stations' | 'tasks';
type TaskFilter = 'all' | 'running' | 'completed' | 'failed';

const MONITOR_TABS: readonly MonitorTab[] = ['stations', 'tasks'];

function buildCardForTask(task: TaskLike, agencyName: string, stepName: string | null, columnsCard?: StepExecutionCardData): StepExecutionCardData {
  if (columnsCard) return columnsCard;
  return {
    key: `${task.id}:${task.stepId ?? 'line'}`,
    taskId: task.id,
    stepId: task.stepId ?? '',
    stepName: stepName ?? agencyName,
    taskLabel: taskLabel(task, agencyName),
    shortId: toShortId(task.id),
    startedLabel: toStartedLabel(task.createdAt),
    status: mapTaskStatus(task.status),
    input: task.input ?? null,
    output: typeof task.output === 'string' ? task.output : null,
    agentName: agencyName,
    agentId: null,
    validationStatus: 'pending',
    executionVenue: task.executionVenue ?? null,
  };
}

export function AgencyKanbanMonitorPane({
  agencyId,
  projectId,
  onSelectTask,
  initialTab = 'stations',
  initialCreateOpen = false,
  createRequestKey = 0,
  active = true,
  hideCreateButton = false,
}: AgencyKanbanMonitorPaneProps) {
  const kanban = useAgencyKanban(agencyId, { subscribeToVisibleTasks: active, projectId });
  const { columns, tasks, steps, isLoading, agencyName, entryStepId, agentOptions } = kanban;
  const utils = trpc.useUtils();
  const lineQuery = trpc.lineRouter.queryLineById.useQuery({ id: agencyId }, { staleTime: 30_000 });
  const lineDescription = (lineQuery.data as { description?: string | null } | undefined)?.description?.trim() ?? '';

  const [activeTab, setActiveTab] = useState<MonitorTab>(initialCreateOpen ? 'tasks' : initialTab);
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [creatingTask, setCreatingTask] = useState(initialCreateOpen);
  const tabRefs = useRef<Record<MonitorTab, HTMLButtonElement | null>>({ stations: null, tasks: null });

  useEffect(() => {
    if (createRequestKey <= 0) return;
    setActiveTab('tasks');
    setCreatingTask(true);
  }, [createRequestKey]);

  useEffect(() => {
    if (!active) return;
    const onNewTask = () => {
      setActiveTab('tasks');
      setCreatingTask(true);
    };
    window.addEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
    return () => window.removeEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
  }, [active]);

  const agentNameById = useMemo(() => new Map(agentOptions.map((agent) => [agent.id, agent.name])), [agentOptions]);

  const orderedStations = useMemo(() => orderStationsFromEntry(steps, entryStepId), [entryStepId, steps]);

  const childrenByParentId = useMemo(() => {
    const map = new Map<string, StepResponse[]>();
    for (const step of steps) {
      if (!step.parentId) continue;
      const list = map.get(step.parentId) ?? [];
      list.push(step);
      map.set(step.parentId, list);
    }
    return map;
  }, [steps]);

  const stepById = useMemo(() => new Map(steps.map((step) => [step.id, step])), [steps]);
  const orderIndexById = useMemo(() => new Map(orderedStations.map((step, idx) => [step.id, idx])), [orderedStations]);

  const cardByTaskId = useMemo(() => {
    const map = new Map<string, StepExecutionCardData>();
    for (const column of columns) {
      for (const card of column.executions) {
        map.set(card.taskId, card);
      }
    }
    return map;
  }, [columns]);

  const projectTasks = useMemo(() => {
    return tasks
      .filter((task) => (!projectId || !task.projectId || task.projectId === projectId) && (!task.agencyId || task.agencyId === agencyId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [agencyId, projectId, tasks]);

  const activeCountByStepId = useMemo(() => {
    const map = new Map<string, number>();
    for (const task of projectTasks) {
      if ((task.status === 'running' || task.status === 'pending') && task.stepId) {
        map.set(task.stepId, (map.get(task.stepId) ?? 0) + 1);
      }
    }
    return map;
  }, [projectTasks]);

  const filteredTasks = useMemo(() => {
    if (taskFilter === 'all') return projectTasks;
    if (taskFilter === 'running') return projectTasks.filter((task) => task.status === 'running' || task.status === 'pending');
    if (taskFilter === 'completed') return projectTasks.filter((task) => task.status === 'completed');
    return projectTasks.filter((task) => task.status === 'failed' || task.status === 'cancelled');
  }, [projectTasks, taskFilter]);

  const runningCount = useMemo(() => projectTasks.filter((task) => task.status === 'running' || task.status === 'pending').length, [projectTasks]);
  const completedCount = useMemo(() => projectTasks.filter((task) => task.status === 'completed').length, [projectTasks]);
  const failedCount = useMemo(() => projectTasks.filter((task) => task.status === 'failed' || task.status === 'cancelled').length, [projectTasks]);

  const summaryLine = useMemo(() => {
    const parts: string[] = [
      uiText('lines.monitor.stationCount', { count: orderedStations.length }),
      uiText('lines.monitor.taskCount', { count: projectTasks.length }),
    ];
    if (runningCount > 0) parts.push(`${runningCount} ${uiText('lines.monitor.runningCount')}`);
    if (completedCount > 0) parts.push(`${completedCount} ${uiText('lines.monitor.completedCount')}`);
    if (failedCount > 0) parts.push(`${failedCount} ${uiText('lines.monitor.failedCount')}`);
    return parts.join(' · ');
  }, [completedCount, failedCount, orderedStations.length, projectTasks.length, runningCount]);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      const currentIndex = MONITOR_TABS.indexOf(activeTab);
      let nextTab: MonitorTab | null = null;
      if (event.key === 'ArrowRight') nextTab = MONITOR_TABS[(currentIndex + 1) % MONITOR_TABS.length] ?? null;
      else if (event.key === 'ArrowLeft') nextTab = MONITOR_TABS[(currentIndex - 1 + MONITOR_TABS.length) % MONITOR_TABS.length] ?? null;
      else if (event.key === 'Home') nextTab = MONITOR_TABS[0] ?? null;
      else if (event.key === 'End') nextTab = MONITOR_TABS[MONITOR_TABS.length - 1] ?? null;
      if (!nextTab) return;
      event.preventDefault();
      setActiveTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    },
    [activeTab],
  );

  const handleOpenTask = useCallback(
    (task: TaskLike) => {
      const currentStepName = task.stepId ? (stepById.get(task.stepId)?.name ?? null) : null;
      onSelectTask(task.id, buildCardForTask(task, agencyName || 'Line', currentStepName, cardByTaskId.get(task.id)));
    },
    [agencyName, cardByTaskId, onSelectTask, stepById],
  );

  const handleTaskCreated = useCallback(
    (createdTask: TaskLike, options?: { stayOnForm?: boolean }) => {
      void utils.taskRouter?.queryTasks?.invalidate?.({ projectId, agencyId });
      if (options?.stayOnForm) return;
      setCreatingTask(false);
      handleOpenTask(createdTask);
    },
    [agencyId, handleOpenTask, projectId, utils],
  );

  const taskFilters: ReadonlyArray<readonly [TaskFilter, string, number]> = [
    ['all', uiText('lines.monitor.filterAll'), projectTasks.length],
    ['running', uiText('lines.monitor.filterRunning'), runningCount],
    ['completed', uiText('lines.monitor.filterCompleted'), completedCount],
    ['failed', uiText('lines.monitor.filterFailed'), failedCount],
  ];

  const stationsTabId = `line-monitor-tab-stations-${agencyId}`;
  const tasksTabId = `line-monitor-tab-tasks-${agencyId}`;
  const resolvedLineName = agencyName || uiText('components.agency.0a20ba');

  return (
    <AgencyKanbanProvider value={kanban}>
      <section
        data-work-surface="agency"
        data-line-monitor="true"
        data-selection-source={`Line: ${resolvedLineName}`}
        data-selection-source-kind="line"
        className={styles.root}
        aria-live="polite"
        aria-label={uiText('projects.operational.workflow.for.agency.c687cc', { value0: resolvedLineName })}
      >
        <header className={styles.header}>
          <h1 className={styles.title}>{resolvedLineName}</h1>
          {lineDescription ? <p className={styles.description}>{lineDescription}</p> : null}
          <p className={styles.metrics}>{summaryLine}</p>
        </header>

        <div className={styles.tabBar} role="tablist" aria-label={uiText('lines.monitor.viewsAria')}>
          <button
            ref={(el) => {
              tabRefs.current.stations = el;
            }}
            id={stationsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === 'stations'}
            tabIndex={activeTab === 'stations' ? 0 : -1}
            className={styles.tabButton}
            onClick={() => setActiveTab('stations')}
            onKeyDown={handleTabKeyDown}
          >
            {uiText('lines.monitor.tabStations')}
          </button>
          <button
            ref={(el) => {
              tabRefs.current.tasks = el;
            }}
            id={tasksTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === 'tasks'}
            tabIndex={activeTab === 'tasks' ? 0 : -1}
            className={styles.tabButton}
            onClick={() => setActiveTab('tasks')}
            onKeyDown={handleTabKeyDown}
          >
            {uiText('lines.monitor.tabTasks')}
          </button>
        </div>

        <div className={styles.scrollBody}>
          {isLoading && orderedStations.length === 0 ? (
            <div className={styles.loadingState}>{uiText('components.loading.bca482')}</div>
          ) : (
            <div className={styles.panelsGrid}>
              <div role="tabpanel" aria-labelledby={stationsTabId} hidden={activeTab !== 'stations'} tabIndex={activeTab === 'stations' ? 0 : undefined}>
                <div className={styles.panelInner}>
                  <div className={styles.sectionHeaderRow}>
                    <h2 className={styles.sectionTitle}>{uiText('lines.monitor.stationTrackTitle')}</h2>
                    {!hideCreateButton ? (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Icon name="Plus" size="sm" />}
                        onClick={() => {
                          setActiveTab('tasks');
                          setCreatingTask(true);
                        }}
                      >
                        {uiText('work.newTask')}
                      </Button>
                    ) : null}
                  </div>

                  {orderedStations.length === 0 ? (
                    <p className={styles.emptyState}>{uiText('chat.no.steps.defined.for.this.agency.351094')}</p>
                  ) : (
                    <ol className={styles.stationList}>
                      {orderedStations.map((station, idx) => {
                        const parallelTracks = childrenByParentId.get(station.id) ?? [];
                        const agentName = station.agentId ? (agentNameById.get(station.agentId) ?? null) : null;
                        const activeHere = activeCountByStepId.get(station.id) ?? 0;
                        const roleLabel =
                          agentName ??
                          (station.stepKind === 'human_gate'
                            ? uiText('lines.stations.humanGateBadge')
                            : station.stepKind === 'quality_gate'
                              ? 'Quality Gate'
                              : station.subAgencyId
                                ? 'Sub-Line'
                                : null);
                        const allRoutes = (station.allowedNextStepIds ?? [])
                          .map((targetId) => stepById.get(targetId))
                          .filter((target): target is StepResponse => Boolean(target));
                        const nonFailRoutes = allRoutes.filter((target) => target.stepKind !== 'fail');
                        const visibleRoutes = nonFailRoutes.length > 0 ? nonFailRoutes : allRoutes;
                        const isLast = idx === orderedStations.length - 1;

                        return (
                          <li
                            key={station.id}
                            className={isLast ? `${styles.stationItem} ${styles.stationItemLast}` : styles.stationItem}
                            data-station-id={station.id}
                          >
                            <div className={styles.stationRail} aria-hidden="true">
                              <span className={styles.stationIndex}>{String(idx + 1).padStart(2, '0')}</span>
                              {!isLast ? (
                                <>
                                  <span className={styles.railDot} />
                                  <span className={styles.railLine} />
                                </>
                              ) : null}
                            </div>

                            <div className={styles.stationContent}>
                              <div className={styles.stationHead}>
                                <h3 className={styles.stationTitle}>
                                  <span>{station.name}</span>
                                  {roleLabel ? (
                                    <>
                                      <span className={styles.middot} aria-hidden="true">
                                        ·
                                      </span>
                                      <span className={styles.stationRole}>{roleLabel}</span>
                                    </>
                                  ) : null}
                                </h3>
                                {activeHere > 0 ? (
                                  <span className={styles.stationActive}>
                                    <Dot status="run" />
                                    <span>
                                      {activeHere} {uiText('lines.monitor.activeCount')}
                                    </span>
                                  </span>
                                ) : null}
                              </div>

                              {station.description?.trim() ? <p className={styles.stationDesc}>{station.description.trim()}</p> : null}

                              {parallelTracks.length > 0 ? (
                                <ul className={styles.parallelList}>
                                  {parallelTracks.map((track) => {
                                    const trackAgent = track.agentId ? (agentNameById.get(track.agentId) ?? null) : null;
                                    return (
                                      <li key={track.id} className={styles.parallelItem}>
                                        <div className={styles.parallelTitle}>
                                          <span>{track.name}</span>
                                          {trackAgent ? (
                                            <>
                                              <span className={styles.middot} aria-hidden="true">
                                                ·
                                              </span>
                                              <span className={styles.stationRole}>{trackAgent}</span>
                                            </>
                                          ) : null}
                                        </div>
                                        {track.description?.trim() ? <p className={styles.parallelDesc}>{track.description.trim()}</p> : null}
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : null}

                              {visibleRoutes.length > 0 ? (
                                <div className={parallelTracks.length > 0 ? `${styles.routesRow} ${styles.routesRowIndented}` : styles.routesRow}>
                                  {visibleRoutes.map((target) => {
                                    const targetOrder = orderIndexById.get(target.id);
                                    const isReturn =
                                      target.stepKind !== 'final' && target.stepKind !== 'fail' && targetOrder !== undefined && targetOrder <= idx;
                                    return (
                                      <span key={target.id} className={styles.routeItem}>
                                        <span className={styles.routeArrow} aria-hidden="true">
                                          {isReturn ? '↩' : '→'}
                                        </span>
                                        <span>{target.name}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              </div>

              <div role="tabpanel" aria-labelledby={tasksTabId} hidden={activeTab !== 'tasks'} tabIndex={activeTab === 'tasks' ? 0 : undefined}>
                <div className={styles.panelInner}>
                  <div className={styles.tasksToolbar}>
                    <fieldset className={styles.filterBar} aria-label={uiText('lines.monitor.filterTasksAria')}>
                      {taskFilters.map(([key, label, count]) => (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={taskFilter === key}
                          className={taskFilter === key ? `${styles.filterBtn} ${styles.filterBtnActive}` : styles.filterBtn}
                          onClick={() => setTaskFilter(key)}
                        >
                          <span>{label}</span>
                          <span className={styles.filterCount}>{count}</span>
                        </button>
                      ))}
                    </fieldset>
                    {!hideCreateButton || creatingTask ? (
                      <Button
                        variant={creatingTask ? 'ghost' : 'primary'}
                        size="sm"
                        leftIcon={<Icon name={creatingTask ? 'X' : 'Plus'} size="sm" />}
                        aria-expanded={creatingTask}
                        onClick={() => setCreatingTask((open) => !open)}
                      >
                        {creatingTask ? uiText('components.cancel.c111e0') : uiText('work.newTask')}
                      </Button>
                    ) : null}
                  </div>

                  {creatingTask ? (
                    <div className={styles.createTaskBox} data-line-new-task-form="true">
                      <AgencyTaskCreateForm agencyId={agencyId} projectId={projectId} compact sidebarDock onCreated={handleTaskCreated} />
                    </div>
                  ) : null}

                  {filteredTasks.length === 0 ? (
                    <p className={styles.emptyState}>{uiText('lines.monitor.noTasksForFilter')}</p>
                  ) : (
                    <ul className={styles.runList} aria-label={uiText('lines.monitor.tasksAria')}>
                      {filteredTasks.map((task) => {
                        const currentStepName = task.stepId ? (stepById.get(task.stepId)?.name ?? null) : null;
                        const dotMeta = getStatusDotPresentation(mapTaskStatus(task.status));
                        return (
                          <li key={task.id} className={styles.runItem}>
                            <button type="button" className={styles.runRow} onClick={() => handleOpenTask(task)}>
                              <span className={styles.runLead}>
                                <Dot status={dotMeta.status} ariaLabel={dotMeta.ariaLabel} className={styles.runDot} />
                                <span className={styles.runTitle}>{taskLabel(task, resolvedLineName)}</span>
                                {currentStepName ? (
                                  <span className={styles.runStation}>
                                    <span className={styles.middot} aria-hidden="true">
                                      ·
                                    </span>
                                    <span>{currentStepName}</span>
                                  </span>
                                ) : null}
                              </span>
                              <span className={styles.runMeta}>
                                <span>{toStartedLabel(task.createdAt)}</span>
                                <span className={styles.runId}>{toShortId(task.id)}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </AgencyKanbanProvider>
  );
}
