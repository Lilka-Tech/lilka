import { useMemo, useState } from 'react';
import { trpc } from '../service';

interface StepData {
  id: string;
  name: string;
  order: number;
  parentId?: string | null;
}

interface TaskData {
  id: string;
  input: string;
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

  const { data: steps = [], isLoading: stepsLoading } =
    trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, {
      enabled: !!agencyId,
    });

  trpc.tasksRouter.subscribeToTasks.useSubscription(agencyId, {
    onData: () => {
      utils.tasksRouter.queryTasksByAgency.invalidate(agencyId);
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
    const rootSteps = (steps as StepData[])
      .filter((s) => !s.parentId)
      .sort((a, b) => a.order - b.order);

    if (rootSteps.length === 0) return [];

    const filtered = searchText
      ? (tasks as TaskData[]).filter((t) =>
          t.input.toLowerCase().includes(searchText.toLowerCase()),
        )
      : (tasks as TaskData[]);

    const columnMap: Map<string, TaskWithPosition[]> = new Map();
    for (const step of rootSteps) {
      columnMap.set(step.id, []);
    }

    for (const task of filtered) {
      const completedIds = task.completedStepIds ?? [];

      let columnIndex = 0;
      for (let i = 0; i < rootSteps.length; i++) {
        if (completedIds.includes(rootSteps[i].id)) {
          columnIndex = i + 1;
        }
      }

      if (columnIndex >= rootSteps.length) {
        columnIndex = rootSteps.length - 1;
      }

      const isWaiting =
        task.status === 'pending' && !!task.dependsOnTaskId;

      const displayStatus = isWaiting ? 'waiting' : task.status;

      const dependencyInfo = isWaiting
        ? `Esperando Task ${task.dependsOnTaskId?.slice(0, 8)}...`
        : undefined;

      const targetStep = rootSteps[columnIndex];
      const tasksInColumn = columnMap.get(targetStep.id);
      tasksInColumn?.push({
        task,
        displayStatus,
        isWaiting,
        dependencyInfo,
      });
    }

    return rootSteps.map((step) => ({
      step,
      tasks: columnMap.get(step.id) ?? [],
    }));
  }, [steps, tasks, searchText]);

  return {
    columns,
    isLoading: tasksLoading || stepsLoading,
    searchText,
    setSearchText,
    createTask: (input: {
      input: string;
      targetStepId?: string;
      dependsOnTaskId?: string;
    }) => createTask.mutateAsync([{ agencyId, ...input }]),
    deleteTask: (taskId: string) => deleteTask.mutate(taskId),
    retryTask: (taskId: string) => retryTask.mutate(taskId),
    isCreating: createTask.isPending,
    allTasks: tasks as TaskData[],
    rootSteps: (steps as StepData[])
      .filter((s) => !s.parentId)
      .sort((a, b) => a.order - b.order),
  };
}
