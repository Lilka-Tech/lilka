import { useMemo } from 'react';
import { buildColumns, computeMetrics, type TaskLike, upsertTaskCache } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { useAgencyTaskLiveSync } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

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
  deleteTask: (taskId: string) => Promise<unknown>;
  isActionPending: boolean;
  currentVersionLabel: string;
  agencyName: string;
  agencyEmoji: string | null;
}

export function useAgencyKanban(agencyId: string, options: UseAgencyKanbanOptions = {}): UseAgencyKanbanReturn {
  const utils = trpc.useUtils();

  // --- Queries ---
  const tasksQuery = trpc.taskRouter.queryTasksByAgency.useQuery({ agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS, refetchInterval: false });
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
        utils.taskRouter.queryTasksByAgency.setData({ agencyId }, (old) => {
          const current = (old ?? []) as TaskLike[];
          return current.filter((currentTask) => currentTask.id !== task.id) as never;
        });
      }
      void utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
    },
  });

  const tasks = (tasksQuery.data ?? []) as unknown as TaskLike[];

  useAgencyTaskLiveSync(agencyId, options.subscribeToVisibleTasks ?? false);

  // --- Derived data ---
  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const agent of (agentsQuery.data ?? []) as AgentResponse[]) {
      if (typeof agent.id === 'string') map.set(agent.id, agent);
    }
    return map;
  }, [agentsQuery.data]);

  const steps = useMemo(() => [...((stepsQuery.data ?? []) as StepResponse[])].sort((a, b) => a.order - b.order), [stepsQuery.data]);

  const agency = (agencyQuery.data ?? null) as { name?: string; emoji?: string | null } | null;
  const agencyName = agency?.name ?? '';
  const agencyEmoji = agency?.emoji ?? null;

  const versions = (versionsQuery.data ?? []) as Array<{ isCurrent?: boolean; versionLabel?: string }>;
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
    deleteTask: (taskId: string) => deleteMutation.mutateAsync({ id: taskId }),
    isActionPending: retryMutation.isPending || cancelMutation.isPending || deleteMutation.isPending,
    currentVersionLabel,
    agencyName,
    agencyEmoji,
  };
}
