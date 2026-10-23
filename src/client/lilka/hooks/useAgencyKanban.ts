import { useResidentPayloadLease } from './useResidentPayloadLease';
import { retainPresentationQuery } from './presentation-query-residency';
import { boundTaskCacheRow, boundTaskCacheRows } from '@/client/lilka/features/task-workflow/hooks/task-cache-presentation';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import {
  AGENCY_KANBAN_TASK_LIMIT,
  buildColumns,
  computeMetrics,
  type TaskLike,
  upsertTaskCache,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { RunColumnData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import {
  cancelCloudTask,
  isCloudExecutionTask,
  mapCloudTaskPayloadToTaskLike,
  retryCloudTask,
} from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { useAgencyCloudTaskLiveSync, useAgencyTaskLiveSync } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';

const AGENCY_KANBAN_STALE_TIME_MS = 30_000;

interface UseAgencyKanbanOptions {
  subscribeToVisibleTasks?: boolean;
  projectId?: string | null;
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
  cloudEnabled: boolean;
  entryStepId: string | null;
  agentOptions: Array<{ id: string; name: string }>;
}

export function useAgencyKanban(agencyId: string, options: UseAgencyKanbanOptions = {}): UseAgencyKanbanReturn {
  const cacheAdmitted = useResidentPayloadLease(`agency:${agencyId}`, 2 * 1024 * 1024, true);
  const utils = trpc.useUtils();
  const { getAccessToken } = useAuth();
  const [cloudActionPending, setCloudActionPending] = useState(false);

  // --- Queries ---
  const tasksQuery = trpc.taskRouter.queryTasksByAgencyMetadata.useQuery(
    { agencyId, limit: AGENCY_KANBAN_TASK_LIMIT },
    { enabled: cacheAdmitted, gcTime: 0, staleTime: AGENCY_KANBAN_STALE_TIME_MS, refetchInterval: false },
  );
  useEffect(() => {
    if (!cacheAdmitted) return;
    return retainPresentationQuery(`agency-metadata:${agencyId}`, () => { void utils.taskRouter.queryTasksByAgencyMetadata.reset({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }); });
  }, [agencyId, cacheAdmitted, utils]);
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });
  const versionsQuery = trpc.agencyVersionRouter.queryVersionsByAgency.useQuery({ agencyId }, { staleTime: AGENCY_KANBAN_STALE_TIME_MS });

  // --- Mutations ---
  const retryMutation = trpc.taskRouter.retryTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
      void utils.taskRouter.queryTasksByAgencyMetadata.invalidate({ agencyId });
    },
  });
  const cancelMutation = trpc.taskRouter.cancelTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
      void utils.taskRouter.queryTasksByAgencyMetadata.invalidate({ agencyId });
    },
  });
  const deleteMutation = trpc.taskRouter.deleteTask.useMutation({
    onSuccess: (task) => {
      if (task) {
        utils.taskRouter.queryTasksByAgencyMetadata.setData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }, (old) => {
          const current = (old ?? []) as TaskLike[];
          return current.filter((currentTask) => currentTask.id !== task.id) as never;
        });
      }
      void utils.taskRouter.queryTasksByAgencyMetadata.invalidate({ agencyId });
    },
  });

  const tasks = useMemo(() => {
    const all = (tasksQuery.data ?? []) as unknown as TaskLike[];
    return all;
  }, [tasksQuery.data]);

  const liveSyncEnabled = cacheAdmitted && (options.subscribeToVisibleTasks ?? false);
  useAgencyTaskLiveSync(agencyId, liveSyncEnabled);
  useAgencyCloudTaskLiveSync(agencyId, liveSyncEnabled);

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

  const agency = (agencyQuery.data ?? null) as { name?: string; entryStepId?: string | null; cloudEnabled?: boolean } | null;
  const agencyName = agency?.name ?? '';
  const cloudEnabled = agency?.cloudEnabled ?? true;
  const entryStepId = agency?.entryStepId ?? null;

  const versions = (versionsQuery.data ?? []) as Array<{ isCurrent?: boolean; versionLabel?: string }>;
  const currentVersion = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
  const currentVersionLabel = currentVersion?.versionLabel ?? 'draft';

  const columns = useMemo(() => buildColumns(tasks, steps, agentMap, agencyName, agencyId), [agencyId, agencyName, agentMap, steps, tasks]);

  const { running, done, errored } = useMemo(() => computeMetrics(tasks), [tasks]);

  const isLoading = tasksQuery.isLoading || stepsQuery.isLoading || agentsQuery.isLoading || agencyQuery.isLoading;

  const applyCloudTaskUpdate = (rawTask: TaskLike) => {
    const cloudTask = boundTaskCacheRow(rawTask);
    upsertTaskCache(utils, agencyId, cloudTask);
    utils.taskRouter.queryTasksByAgencyMetadata.setData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }, (old) => {
      const current = (old ?? []) as TaskLike[];
      const index = current.findIndex((task) => task.id === cloudTask.id);
      if (index === -1) return boundTaskCacheRows([cloudTask, ...current]) as never;
      const next = [...current];
      next[index] = { ...next[index], ...cloudTask, executionVenue: 'cloud' };
      return boundTaskCacheRows(next) as never;
    });
  };

  const handleRetryTask = (taskId: string) => {
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (isCloudExecutionTask(task)) {
      setCloudActionPending(true);
      void retryCloudTask(taskId, getAccessToken)
        .then((payload) => {
          applyCloudTaskUpdate(mapCloudTaskPayloadToTaskLike(payload));
        })
        .finally(() => setCloudActionPending(false));
      return;
    }
    retryMutation.mutate({ id: taskId });
  };

  const handleCancelTask = (taskId: string) => {
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (isCloudExecutionTask(task)) {
      setCloudActionPending(true);
      void cancelCloudTask(taskId, getAccessToken)
        .then((payload) => {
          applyCloudTaskUpdate(mapCloudTaskPayloadToTaskLike(payload));
        })
        .finally(() => setCloudActionPending(false));
      return;
    }
    cancelMutation.mutate({ id: taskId });
  };

  return {
    columns,
    tasks,
    steps,
    running,
    done,
    errored,
    isLoading,
    refetch: () => tasksQuery.refetch(),
    retryTask: handleRetryTask,
    cancelTask: handleCancelTask,
    deleteTask: (taskId: string) => deleteMutation.mutateAsync({ id: taskId }),
    isActionPending: retryMutation.isPending || cancelMutation.isPending || deleteMutation.isPending || cloudActionPending,
    currentVersionLabel,
    agencyName,
    cloudEnabled,
    entryStepId,
    agentOptions,
  };
}
