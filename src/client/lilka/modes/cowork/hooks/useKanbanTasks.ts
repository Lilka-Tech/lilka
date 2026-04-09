import { useMemo, useState } from 'react';
import type { TaskDto } from '@/server/modules/lilka/tasks/inbound/dtos/task.dtos';
import { trpc } from '@/client/lilka/service';
import type { StepData } from '@/client/lilka/modes/cowork/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data';
import { isStepExecutable, ENTRYPOINT_STEP_NAME, OUTPUT_STEP_NAME } from '@/client/lilka/modes/cowork/components/organisms/AgencyDetail/KanbanBoard/task-detail.helpers';

export interface TaskData extends TaskDto {
  id: string;
  input: string;
  output?: string | null;
  status: 'pending' | 'running' | 'completed' | 'failed';
  completedStepIds?: string[];
  targetStepId?: string | null;
  dependsOnTaskId?: string | null;
  createdAt: Date;
  agency: { id: string; name: string };
}

export interface TaskWithPosition {
  task: TaskData;
  displayStatus: 'pending' | 'running' | 'completed' | 'failed' | 'waiting';
  isWaiting: boolean;
  dependencyInfo?: string;
}

export interface KanbanColumnData {
  step: StepData;
  tasks: TaskWithPosition[];
}

export function useKanbanTasks(agencyId: string) {
  const [searchText, setSearchText] = useState('');
  const utils = trpc.useUtils();

  const { data: tasks = [], isLoading: tasksLoading } =
    trpc.tasksRouter.queryTasksByAgency.useQuery(agencyId, {
      enabled: !!agencyId,
    });
  const typedTasks = tasks as unknown as TaskData[];

  const hasActiveTasks = typedTasks.some(
    (t) => t.status === 'pending' || t.status === 'running',
  );

  const { data: steps = [], isLoading: stepsLoading } =
    trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, {
      enabled: !!agencyId,
    });
  const typedSteps = steps as StepData[];

  trpc.tasksRouter.subscribeToTasks.useSubscription(agencyId, {
    enabled: hasActiveTasks,
    onData: (updatedTask) => {
      const updated = updatedTask as unknown as TaskData;
      if (updated?.id && updated.agencyId === agencyId) {
        // Optimistic update: merge the updated task into the cache immediately
        utils.tasksRouter.queryTasksByAgency.setData(agencyId, (prev) => {
          if (!prev) return prev;
          const exists = prev.some((t) => (t as unknown as TaskData).id === updated.id);
          if (exists) {
            return prev.map((t) =>
              (t as unknown as TaskData).id === updated.id ? (updated as unknown as typeof t) : t,
            );
          }
          return [...prev, updated as unknown as (typeof prev)[number]];
        });
      } else {
        utils.tasksRouter.queryTasksByAgency.invalidate(agencyId);
      }
    },
  });

  const createTask = trpc.tasksRouter.createTasks.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasksByAgency.invalidate(agencyId);
    },
  });

  const deleteTask = trpc.tasksRouter.deleteTask.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasksByAgency.invalidate(agencyId);
    },
  });

  const retryTask = trpc.tasksRouter.retryTask.useMutation({
    onSuccess: () => {
      utils.tasksRouter.queryTasksByAgency.invalidate(agencyId);
    },
  });

  const columns = useMemo(() => {
    const allRootSteps = typedSteps
      .filter((s) => !s.parentId)
      .sort((a, b) => a.order - b.order);

    if (allRootSteps.length === 0) return [];

    const executableSteps = allRootSteps.filter(
      (s) =>
        s.name !== ENTRYPOINT_STEP_NAME &&
        s.name !== OUTPUT_STEP_NAME &&
        isStepExecutable(s, typedSteps),
    );

    const filtered = searchText
      ? typedTasks.filter((t) => t.input.toLowerCase().includes(searchText.toLowerCase()))
      : typedTasks;

    const filaStep: StepData = { id: '__fila__', name: 'Fila', order: -1 };
    const doneStep: StepData = { id: '__done__', name: 'Concluído', order: 9999 };

    const columnMap = new Map<string, TaskWithPosition[]>();
    columnMap.set(filaStep.id, []);
    for (const step of executableSteps) {
      columnMap.set(step.id, []);
    }
    columnMap.set(doneStep.id, []);

    const execStepIdSet = new Set(executableSteps.map((s) => s.id));

    for (const task of filtered) {
      const completedIds = task.completedStepIds ?? [];

      const isWaiting = task.status === 'pending' && !!task.dependsOnTaskId;
      const displayStatus = isWaiting ? 'waiting' : task.status;
      const dependencyInfo = isWaiting
        ? `Esperando Task ${task.dependsOnTaskId?.slice(0, 8)}...`
        : undefined;

      const taskWithPos: TaskWithPosition = {
        task,
        displayStatus,
        isWaiting,
        dependencyInfo,
      };

      if (task.status === 'completed') {
        columnMap.get(doneStep.id)!.push(taskWithPos);
        continue;
      }

      // Find the first uncompleted executable step
      const currentStepIndex = executableSteps.findIndex(
        (s) => !completedIds.includes(s.id),
      );

      if (currentStepIndex === -1) {
        // All executable steps completed
        columnMap.get(doneStep.id)!.push(taskWithPos);
      } else if (currentStepIndex === 0 && task.status === 'pending') {
        // No executable step work started yet
        columnMap.get(filaStep.id)!.push(taskWithPos);
      } else {
        // Currently at this executable step
        columnMap.get(executableSteps[currentStepIndex].id)!.push(taskWithPos);
      }
    }

    return [
      { step: filaStep, tasks: columnMap.get(filaStep.id)! },
      ...executableSteps.map((step) => ({ step, tasks: columnMap.get(step.id)! })),
      { step: doneStep, tasks: columnMap.get(doneStep.id)! },
    ];
  }, [typedSteps, typedTasks, searchText]);

  return {
    columns,
    isLoading: tasksLoading || stepsLoading,
    searchText,
    setSearchText,
    createTask: (input: {
      input: string;
      targetStepId?: string;
      dependsOnTaskId?: string;
    }) => createTask.mutateAsync([{ type: 'agency' as const, agencyId, ...input }]),
    deleteTask: (taskId: string) => deleteTask.mutate(taskId),
    retryTask: (taskId: string) => retryTask.mutate(taskId),
    isCreating: createTask.isPending,
    allTasks: typedTasks,
    rootSteps: typedSteps
      .filter((s) => !s.parentId)
      .sort((a, b) => a.order - b.order),
  };
}
