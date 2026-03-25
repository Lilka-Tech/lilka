import { useCallback } from 'react';
import { trpc } from '../../../../service';

export interface WorkflowColumn {
  parentStep: StepData;
  parallelSteps: StepData[];
}

export interface StepData {
  id: string;
  name: string;
  description?: string;
  order: number;
  agentId?: string;
  subAgencyId?: string;
  parentId?: string;
  numberOfReexecutions?: number;
}

function toStepData(raw: any): StepData {
  return {
    id: raw.id as string,
    name: raw.name as string,
    description: raw.description as string | undefined,
    order: (raw.order as number) ?? 0,
    agentId: raw.agentId as string | undefined,
    subAgencyId: raw.subAgencyId as string | undefined,
    parentId: raw.parentId as string | undefined,
    numberOfReexecutions: raw.numberOfReexecutions as number | undefined,
  };
}

export function useWorkflowSteps(agencyId: string) {
  const utils = trpc.useUtils();

  const { data: rawSteps, isLoading } = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, {
    enabled: !!agencyId,
  });
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const invalidate = useCallback(() => {
    utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
  }, [utils, agencyId]);

  const createStepMutation = trpc.stepRouter.createStep.useMutation({ onSuccess: invalidate });
  const updateStepMutation = trpc.stepRouter.updateStep.useMutation({ onSuccess: invalidate });
  const deleteStepMutation = trpc.stepRouter.deleteStep.useMutation({ onSuccess: invalidate });

  // Parse and group steps into columns
  const steps = (rawSteps || []).map(toStepData);
  const topLevel = steps.filter((s) => !s.parentId).sort((a, b) => a.order - b.order);

  const childMap = new Map<string, StepData[]>();
  for (const s of steps) {
    if (s.parentId) {
      const arr = childMap.get(s.parentId) || [];
      arr.push(s);
      childMap.set(s.parentId, arr);
    }
  }

  const columns: WorkflowColumn[] = topLevel.map((step) => ({
    parentStep: step,
    parallelSteps: childMap.get(step.id) || [],
  }));

  // Add a sequential step after a given order position
  const addSequentialStep = useCallback(
    async (afterOrder: number, type: 'step' | 'subAgency') => {
      const newOrder = afterOrder + 1;
      // Shift subsequent steps
      const toShift = topLevel.filter((s) => s.order >= newOrder);
      await Promise.all(
        toShift.map((s) => updateStepMutation.mutateAsync({ id: s.id, order: s.order + 1 })),
      );
      // Create the new step
      createStepMutation.mutate({
        agencyId,
        name: type === 'subAgency' ? 'Nova Sub-agência' : 'Novo Step',
        order: newOrder,
      });
    },
    [agencyId, topLevel, createStepMutation, updateStepMutation],
  );

  // Add a parallel step under a parent
  const addParallelStep = useCallback(
    (parentId: string, type: 'step' | 'subAgency') => {
      const parent = topLevel.find((s) => s.id === parentId);
      createStepMutation.mutate({
        agencyId,
        name: type === 'subAgency' ? 'Nova Sub-agência' : 'Step Paralelo',
        order: parent?.order ?? 0,
        parentId,
      });
    },
    [agencyId, topLevel, createStepMutation],
  );

  // Update a step's fields
  const updateStep = useCallback(
    (
      id: string,
      data: {
        name?: string;
        description?: string;
        order?: number;
        agentId?: string;
        subAgencyId?: string;
        numberOfReexecutions?: number;
      },
    ) => {
      updateStepMutation.mutate({ id, ...data });
    },
    [updateStepMutation],
  );

  // Delete a step (cascade children first)
  const deleteStep = useCallback(
    async (id: string) => {
      const children = childMap.get(id) || [];
      // Delete children first
      await Promise.all(children.map((c) => deleteStepMutation.mutateAsync(c.id)));
      // Then delete the step itself
      deleteStepMutation.mutate(id);
    },
    [childMap, deleteStepMutation],
  );

  // Reorder: move a step to a new index in the top-level sequence
  const reorderStep = useCallback(
    async (stepId: string, newIndex: number) => {
      const oldIndex = topLevel.findIndex((s) => s.id === stepId);
      if (oldIndex === -1 || oldIndex === newIndex) return;

      // Build new order
      const reordered = [...topLevel];
      const [moved] = reordered.splice(oldIndex, 1);
      reordered.splice(newIndex, 0, moved);

      // Update all orders
      await Promise.all(
        reordered.map((s, i) => {
          if (s.order !== i) {
            return updateStepMutation.mutateAsync({ id: s.id, order: i });
          }
          return Promise.resolve();
        }),
      );
    },
    [topLevel, updateStepMutation],
  );

  return {
    columns,
    isLoading,
    agents: agents || [],
    agencies: agencies || [],
    addSequentialStep,
    addParallelStep,
    updateStep,
    deleteStep,
    reorderStep,
    isPending:
      createStepMutation.isPending || updateStepMutation.isPending || deleteStepMutation.isPending,
  };
}
