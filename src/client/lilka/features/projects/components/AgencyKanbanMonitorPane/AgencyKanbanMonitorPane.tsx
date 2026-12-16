import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { mapTaskStatus, type TaskLike, taskLabel, toShortId, toStartedLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { resolveWorkSurfaceFromFocus } from '@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { orderStationsFromEntry } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import { AgencyKanbanProvider } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_AGENCY_TASK_EVENT } from '@/client/lilka/lib/events';
import { projectHarnessResourcePath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import styles from './AgencyKanbanMonitorPane.module.css';

export interface AgencyKanbanMonitorPaneProps {
  agencyId: string;
  projectId: string;
  onSelectTask: (taskId: string, card: StepExecutionCardData) => void;
  onTaskCreated?: (task: TaskLike) => void;
  showTaskForm?: boolean;
}

type TaskFilter = 'all' | 'running' | 'completed' | 'failed';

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

export function AgencyKanbanMonitorPane({ agencyId, projectId, onSelectTask, onTaskCreated, showTaskForm = true }: AgencyKanbanMonitorPaneProps) {
  const navigate = useNavigate();
  const kanban = useAgencyKanban(agencyId, { subscribeToVisibleTasks: true, projectId });
  const { columns, tasks, steps, isLoading, agencyName, entryStepId, agentOptions } = kanban;
  const lineQuery = trpc.lineRouter.queryLineById.useQuery({ id: agencyId }, { staleTime: 30_000 });
  const lineDescription = (lineQuery.data as { description?: string | null } | undefined)?.description?.trim() ?? '';

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [taskFormOpen, setTaskFormOpen] = useState(false);
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');

  useEffect(() => {
    const onNewTask = () => {
      if (resolveWorkSurfaceFromFocus() !== 'agency') return;
      if (showTaskForm) setTaskFormOpen(true);
    };
    window.addEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
    return () => window.removeEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
  }, [showTaskForm]);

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

  const handleOpenTask = useCallback(
    (task: TaskLike) => {
      const currentStepName = task.stepId ? (stepById.get(task.stepId)?.name ?? null) : null;
      onSelectTask(task.id, buildCardForTask(task, agencyName || 'Line', currentStepName, cardByTaskId.get(task.id)));
    },
    [agencyName, cardByTaskId, onSelectTask, stepById],
  );

  return (
    <section
      data-work-surface="agency"
      data-work-main="true"
      data-line-monitor="true"
      className={styles.root}
      aria-live="polite"
      aria-label={uiText('projects.operational.workflow.for.agency.c687cc', { value0: agencyName || uiText('components.agency.0a20ba') })}
    >
      <header className={styles.header}>
        <div className={styles.headerMain}>
          <span className={styles.eyebrow}>
            <Icon name="Agency" size="sm" aria-hidden="true" />
            <span>Line</span>
          </span>
          <h1 className={styles.title}>{agencyName || uiText('components.agency.0a20ba')}</h1>
          {lineDescription ? <p className={styles.description}>{lineDescription}</p> : null}
          <div className={styles.statsRow}>
            <span className={styles.statPill}>
              {orderedStations.length} {orderedStations.length === 1 ? 'station' : 'stations'}
            </span>
            <span className={styles.statPill}>
              {projectTasks.length} {projectTasks.length === 1 ? 'execução' : 'execuções'}
            </span>
            {runningCount > 0 ? <span className={`${styles.statPill} ${styles.statPillRunning}`}>{runningCount} em execução</span> : null}
            {completedCount > 0 ? <span className={`${styles.statPill} ${styles.statPillDone}`}>{completedCount} concluída(s)</span> : null}
            {failedCount > 0 ? <span className={`${styles.statPill} ${styles.statPillError}`}>{failedCount} falha(s)</span> : null}
          </div>
        </div>
        <div className={styles.headerActions}>
          {projectId ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Settings" size="sm" />}
              onClick={() => navigate(projectHarnessResourcePath(projectId, 'lines', agencyId, 'flow'))}
            >
              Configurar Line
            </Button>
          ) : null}
          {showTaskForm ? (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Plus" size="sm" />}
              aria-expanded={taskFormOpen}
              aria-controls="agency-task-create-surface"
              onClick={() => setTaskFormOpen(true)}
            >
              {uiText('projects.create.task.5fdd2e')}
            </Button>
          ) : null}
        </div>
      </header>

      <div className={styles.scrollBody}>
        {isLoading && orderedStations.length === 0 ? (
          <div className={styles.loadingState}>{uiText('components.loading.bca482')}</div>
        ) : (
          <div className={styles.container}>
            <section className={styles.section} aria-label="Stations da Line">
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Trilha de Stations</h2>
              </div>

              {orderedStations.length === 0 ? (
                <div className={styles.emptyCard}>
                  <span>{uiText('chat.no.steps.defined.for.this.agency.351094')}</span>
                </div>
              ) : (
                <div className={styles.stationTrail}>
                  {orderedStations.map((station, idx) => {
                    const isEntry = station.id === entryStepId || (idx === 0 && !entryStepId);
                    const parallelTracks = childrenByParentId.get(station.id) ?? [];
                    const agentName = station.agentId ? (agentNameById.get(station.agentId) ?? null) : null;
                    const activeHere = activeCountByStepId.get(station.id) ?? 0;
                    const kindLabel =
                      station.stepKind === 'quality_gate' ? 'Quality Gate' : station.subAgencyId ? 'Sub-Line' : parallelTracks.length > 0 ? 'Paralela' : null;
                    const routes = (station.allowedNextStepIds ?? [])
                      .map((targetId) => stepById.get(targetId))
                      .filter((target): target is StepResponse => Boolean(target));

                    return (
                      <Fragment key={station.id}>
                        {idx > 0 ? <div className={styles.stationConnector} aria-hidden="true" /> : null}
                        <article className={isEntry ? `${styles.stationCard} ${styles.stationCardEntry}` : styles.stationCard} data-station-id={station.id}>
                          <div className={styles.stationTop}>
                            <div className={styles.stationIdentity}>
                              <span className={styles.stationIndex}>{String(idx + 1).padStart(2, '0')}</span>
                              <span className={styles.stationName}>{station.name}</span>
                              {isEntry ? <span className={styles.entryTag}>Entrada</span> : null}
                              {kindLabel ? <span className={styles.kindTag}>{kindLabel}</span> : null}
                            </div>
                            <div className={styles.stationMetaRight}>
                              {agentName ? (
                                <span className={styles.agentChip}>
                                  <Icon name="Agents" size="sm" aria-hidden="true" />
                                  <span>{agentName}</span>
                                </span>
                              ) : null}
                              {activeHere > 0 ? <span className={`${styles.statPill} ${styles.statPillRunning}`}>{activeHere} ativa(s)</span> : null}
                            </div>
                          </div>

                          {station.description?.trim() ? <p className={styles.stationDesc}>{station.description.trim()}</p> : null}

                          {parallelTracks.length > 0 ? (
                            <div className={styles.parallelGrid}>
                              {parallelTracks.map((track) => {
                                const trackAgent = track.agentId ? (agentNameById.get(track.agentId) ?? null) : null;
                                return (
                                  <div key={track.id} className={styles.parallelTrack}>
                                    <div className={styles.parallelTrackHead}>
                                      <span className={styles.parallelTrackName}>{track.name}</span>
                                      {trackAgent ? <span className={styles.kindTag}>{trackAgent}</span> : null}
                                    </div>
                                    {track.description?.trim() ? <p className={styles.parallelTrackDesc}>{track.description.trim()}</p> : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}

                          {routes.length > 0 ? (
                            <div className={styles.routesRow}>
                              <span className={styles.routesLabel}>send_task →</span>
                              {routes.map((target) => {
                                if (target.stepKind === 'final') {
                                  return (
                                    <span key={target.id} className={`${styles.routeChip} ${styles.routeTerminal}`}>
                                      ✓ {target.name}
                                    </span>
                                  );
                                }
                                if (target.stepKind === 'fail') {
                                  return (
                                    <span key={target.id} className={`${styles.routeChip} ${styles.routeTerminal}`}>
                                      × {target.name}
                                    </span>
                                  );
                                }
                                const targetOrder = orderIndexById.get(target.id);
                                const isReturn = targetOrder !== undefined && targetOrder <= idx;
                                return (
                                  <span key={target.id} className={`${styles.routeChip} ${isReturn ? styles.routeReturn : styles.routeForward}`}>
                                    {isReturn ? `↩ Retorno · ${target.name}` : `→ ${target.name}`}
                                  </span>
                                );
                              })}
                            </div>
                          ) : null}
                        </article>
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </section>

            <section className={styles.section} aria-label="Execuções da Line">
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Execuções ({filteredTasks.length})</h2>
                <div className={styles.filterGroup} role="group" aria-label="Filtrar execuções por status">
                  {(
                    [
                      ['all', `Todas (${projectTasks.length})`],
                      ['running', `Em execução (${runningCount})`],
                      ['completed', `Concluídas (${completedCount})`],
                      ['failed', `Falhas (${failedCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={taskFilter === key ? `${styles.filterBtn} ${styles.filterBtnActive}` : styles.filterBtn}
                      onClick={() => setTaskFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTasks.length === 0 ? (
                <div className={styles.emptyCard}>
                  <span>Nenhuma execução registrada para este filtro.</span>
                  {showTaskForm && taskFilter === 'all' ? (
                    <Button variant="default" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setTaskFormOpen(true)}>
                      {uiText('projects.create.task.5fdd2e')}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <ul className={styles.taskList}>
                  {filteredTasks.map((task) => {
                    const currentStepName = task.stepId ? (stepById.get(task.stepId)?.name ?? null) : null;
                    return (
                      <li key={task.id}>
                        <button type="button" className={styles.taskRow} onClick={() => handleOpenTask(task)}>
                          <div className={styles.taskRowMain}>
                            <span className={styles.taskPrompt}>{taskLabel(task, agencyName || 'Line')}</span>
                            <div className={styles.taskMeta}>
                              <StatusChip status={mapTaskStatus(task.status)} />
                              {currentStepName ? <span className={styles.taskStationTag}>{currentStepName}</span> : null}
                              <span>{toStartedLabel(task.createdAt)}</span>
                              <span className={styles.taskId}>{toShortId(task.id)}</span>
                            </div>
                          </div>
                          <Icon name="ChevR" size="sm" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      {showTaskForm && (
        <div id="agency-task-create-surface">
          <Dialog
            open={taskFormOpen}
            onClose={() => setTaskFormOpen(false)}
            size="xl"
            title={uiText('projects.create.task.5fdd2e')}
            description={agencyName || uiText('components.agency.0a20ba')}
          >
            <AgencyKanbanProvider value={kanban}>
              <AgencyTaskCreateForm
                agencyId={agencyId}
                projectId={projectId}
                sidebarDock
                textareaRef={textareaRef}
                onCreated={(task, options) => {
                  onTaskCreated?.(task);
                  if (!options?.stayOnForm) setTaskFormOpen(false);
                }}
              />
            </AgencyKanbanProvider>
          </Dialog>
        </div>
      )}
    </section>
  );
}
