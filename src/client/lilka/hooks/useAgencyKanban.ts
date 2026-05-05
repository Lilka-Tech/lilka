import { useMemo } from 'react';
import { buildColumns, computeMetrics, type TaskLike, upsertTaskCache } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';

const LIVE_TASK_STATUSES = new Set(['pending', 'running']);
const AGENCY_KANBAN_STALE_TIME_MS = 30_000;

interface UseAgencyKanbanOptions {
  subscribeToVisibleTasks?: boolean;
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
  isActionPending: boolean;
  currentVersionLabel: string;
  agencyName: string;
  agencyEmoji: string | null;
}

export function useAgencyKanban(agencyId: string, options: UseAgencyKanbanOptions = {}): UseAgencyKanbanReturn {
  const utils = trpc.useUtils();
  const subscribeToVisibleTasks = options.subscribeToVisibleTasks ?? false;

  // --- Queries ---
  const tasksQuery = trpc.tasksRouter.queryTasksByAgency.useQuery({ agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const versionsQuery = trpc.agencyVersionRouter.queryVersionsByAgency.useQuery({ agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });

  // --- Mutations ---
  const retryMutation = trpc.tasksRouter.retryTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
    },
  });
  const cancelMutation = trpc.tasksRouter.cancelTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
    },
  });

  const tasks = (tasksQuery.data ?? []) as unknown as TaskLike[];
  const liveTaskIds = useMemo(() => tasks.filter((task) => LIVE_TASK_STATUSES.has(task.status)).map((task) => task.id), [tasks]);

  // --- Subscription for visible non-terminal tasks only ---
  trpc.tasksRouter.subscribeToTasks.useSubscription(
    { agencyId, taskIds: liveTaskIds },
    {
      enabled: subscribeToVisibleTasks && liveTaskIds.length > 0,
      onData: (raw: unknown) => {
        const task = raw as TaskLike | null;
        if (!task?.id || (task.agencyId && task.agencyId !== agencyId)) return;
        upsertTaskCache(utils, agencyId, task);
      },
    },
  );

  // --- Derived data ---
  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const agent of agentsQuery.data ?? []) map.set(agent.id, agent);
    return map;
  }, [agentsQuery.data]);

  const steps = useMemo(() => [...((stepsQuery.data ?? []) as StepResponse[])].sort((a, b) => a.order - b.order), [stepsQuery.data]);

  const agency = agencyQuery.data ?? null;
  const agencyName = agency?.name ?? '';
  const agencyEmoji = agency?.emoji ?? null;

  const versions = versionsQuery.data ?? [];
  const currentVersion = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
  const currentVersionLabel = currentVersion?.versionLabel ?? 'draft';

  const columns = useMemo(() => buildColumns(tasks, steps, agentMap, agencyName), [tasks, steps, agentMap, agencyName]);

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
    isActionPending: retryMutation.isPending || cancelMutation.isPending,
    currentVersionLabel,
    agencyName,
    agencyEmoji,
  };
}
