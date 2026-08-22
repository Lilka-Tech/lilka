import { useMemo } from 'react';
import {
  AGENCY_KANBAN_TASK_LIMIT,
  buildColumns,
  computeMetrics,
  type TaskLike,
  upsertTaskCache,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { useAgencyTaskLiveSync } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useProjectChanges } from '@/client/lilka/features/change-scopes/hooks/useProjectChanges';
import { buildTaskIntegrationIndex } from '@/client/lilka/features/task-workflow/utils/taskIntegration';
import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';

const AGENCY_KANBAN_STALE_TIME_MS = 30_000;

interface UseAgencyKanbanOptions {
  subscribeToVisibleTasks?: boolean;
  archived?: boolean;
  projectId?: string | null;
}

const TASK_ARCHIVE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const TERMINAL_TASK_STATUSES = new Set<TaskLike['status']>(['completed', 'failed', 'cancelled']);

export function isTaskArchived(task: TaskLike, now = Date.now()): boolean {
  if (!TERMINAL_TASK_STATUSES.has(task.status)) return false;
  const terminalAt = new Date(task.updatedAt ?? task.createdAt).getTime();
  return Number.isFinite(terminalAt) && now - terminalAt >= TASK_ARCHIVE_AFTER_MS;
}

export interface UseAgencyKanbanReturn {
  columns: RunColumnData[];
  tasks: TaskLike[];
  steps: StepResponse[];
  running: number;
  done: number;
  errored: number;
  isLoading: boolean;
  refetch: () => void;
  retryTask: (taskId: string) => void;
  cancelTask: (taskId: string) => void;
  deleteTask: (taskId: string) => Promise<unknown>;
  integrateTask: (scopeId: string) => void;
  isActionPending: boolean;
  isIntegrating: boolean;
  currentVersionLabel: string;
  agencyName: string;
  agencyEmoji: string | null;
  agentOptions: Array<{ id: string; name: string }>;
}

export function useAgencyKanban(agencyId: string, options: UseAgencyKanbanOptions = {}): UseAgencyKanbanReturn {
  const utils = trpc.useUtils();

  // --- Queries ---
  const tasksQuery = trpc.taskRouter.queryTasksByAgency.useQuery(
    { agencyId, limit: AGENCY_KANBAN_TASK_LIMIT },
    { staleTime: AGENCY_KANBAN_STALE_TIME_MS, refetchInterval: false },
  );
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const versionsQuery = trpc.agencyVersionRouter.queryVersionsByAgency.useQuery({ agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });

  // --- Mutations ---
  const retryMutation = trpc.taskRouter.retryTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
      void utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
    },
  });
  const cancelMutation = trpc.taskRouter.cancelTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
      void utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
    },
  });
  const deleteMutation = trpc.taskRouter.deleteTask.useMutation({
    onSuccess: (task) => {
      if (task) {
        utils.taskRouter.queryTasksByAgency.setData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }, (old) => {
          const current = (old ?? []) as TaskLike[];
          return current.filter((currentTask) => currentTask.id !== task.id) as never;
        });
      }
      void utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
    },
  });

  const tasks = useMemo(() => {
    const all = (tasksQuery.data ?? []) as unknown as TaskLike[];
    return all.filter((task) => isTaskArchived(task) === Boolean(options.archived));
  }, [options.archived, tasksQuery.data]);

  const resolvedProjectId = options.projectId ?? tasks.find((task) => task.projectId)?.projectId ?? null;
  const projectChanges = useProjectChanges(resolvedProjectId, Boolean(resolvedProjectId));
  const taskIntegrationById = useMemo(
    () => buildTaskIntegrationIndex((projectChanges.data?.scopes ?? []) as ProjectScopeSummary[]),
    [projectChanges.data?.scopes],
  );

  const integrateScope = trpc.changeScopeRouter.integrateNow.useMutation({
    onSuccess: () => {
      void projectChanges.refetch();
      void tasksQuery.refetch();
    },
  });

  useAgencyTaskLiveSync(agencyId, options.subscribeToVisibleTasks ?? false);

  // --- Derived data ---
  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const agent of (agentsQuery.data ?? []) as AgentResponse[]) {
      if (typeof agent.id === 'string') map.set(agent.id, agent);
    }
    return map;
  }, [agentsQuery.data]);
  const agentOptions = useMemo(() => ((agentsQuery.data ?? []) as AgentResponse[]).map((agent) => ({ id: agent.id, name: agent.name })), [agentsQuery.data]);

  const steps = useMemo(() => [...((stepsQuery.data ?? []) as StepResponse[])].sort(compareAgencySteps), [stepsQuery.data]);

  const agency = (agencyQuery.data ?? null) as { name?: string; emoji?: string | null } | null;
  const agencyName = agency?.name ?? '';
  const agencyEmoji = agency?.emoji ?? null;

  const versions = (versionsQuery.data ?? []) as Array<{ isCurrent?: boolean; versionLabel?: string }>;
  const currentVersion = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
  const currentVersionLabel = currentVersion?.versionLabel ?? 'draft';

  const columns = useMemo(
    () => buildColumns(tasks, steps, agentMap, agencyName, taskIntegrationById),
    [agencyName, agentMap, steps, taskIntegrationById, tasks],
  );

  const { running, done, errored } = useMemo(() => computeMetrics(tasks), [tasks]);

  const isLoading = tasksQuery.isLoading || stepsQuery.isLoading || agentsQuery.isLoading || agencyQuery.isLoading;

  return {
    columns,
    tasks,
    steps,
    running,
    done,
    errored,
    isLoading,
    refetch: () => tasksQuery.refetch(),
    retryTask: (taskId: string) => retryMutation.mutate({ id: taskId }),
    cancelTask: (taskId: string) => cancelMutation.mutate({ id: taskId }),
    deleteTask: (taskId: string) => deleteMutation.mutateAsync({ id: taskId }),
    integrateTask: (scopeId: string) => integrateScope.mutate({ scopeId }),
    isActionPending: retryMutation.isPending || cancelMutation.isPending || deleteMutation.isPending,
    isIntegrating: integrateScope.isPending,
    currentVersionLabel,
    agencyName,
    agencyEmoji,
    agentOptions,
  };
}
