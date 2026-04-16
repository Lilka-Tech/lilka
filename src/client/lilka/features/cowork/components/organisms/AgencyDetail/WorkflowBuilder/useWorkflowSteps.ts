import { useCallback } from 'react';
import { trpc } from '@/client/lilka/service';
import type { CreateStepInput, UpdateStepInput } from '@/server/lilka/steps/domain/dtos/step.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';
import { buildReorderUpdates, buildWorkflowColumns, toStepData, type WorkflowColumn } from './workflow-step-data';

export type { StepData, WorkflowColumn } from './workflow-step-data';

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
  const steps = ((rawSteps ?? []) as StepResponse[]).map(toStepData);
  const topLevel = steps.filter((step) => !step.parentId).sort((a, b) => a.order - b.order);
  const columns: WorkflowColumn[] = buildWorkflowColumns(steps);

  // Add a sequential step after a given order position
  const addSequentialStep = useCallback(
    async (afterOrder: number) => {
      const newOrder = afterOrder + 1;
      const toShift = topLevel.filter((s) => s.order >= newOrder);
      await Promise.all(toShift.map((s) => updateStepMutation.mutateAsync({ id: s.id, order: s.order + 1 })));
      const input: CreateStepInput = {
        agencyId,
        name: 'Novo Step',
        order: newOrder,
      };
      createStepMutation.mutate(input);
    },
    [agencyId, topLevel, createStepMutation, updateStepMutation],
  );

  // Add parallel steps under a parent (creates 2 if none exist yet)
  const addParallelStep = useCallback(
    async (parentId: string) => {
      const parent = topLevel.find((s) => s.id === parentId);
      const existing = columns.find((column) => column.parentStep.id === parentId)?.parallelSteps ?? [];
      const baseName = 'Paralelo';
      const order = parent?.order ?? 0;

      if (existing.length === 0) {
        await createStepMutation.mutateAsync({
          agencyId,
          name: `${baseName} 1`,
          order,
          parentId,
        });
        createStepMutation.mutate({
          agencyId,
          name: `${baseName} 2`,
          order,
          parentId,
        });
      } else {
        createStepMutation.mutate({
          agencyId,
          name: `${baseName} ${existing.length + 1}`,
          order,
          parentId,
        });
      }
    },
    [agencyId, columns, topLevel, createStepMutation],
  );

  // Update a step's fields
  const updateStep = useCallback(
    (id: string, data: Omit<UpdateStepInput, 'id'>) => {
      updateStepMutation.mutate({ id, ...data });
    },
    [updateStepMutation],
  );

  // Delete a step (cascade children first)
  const deleteStep = useCallback(
    async (id: string) => {
      const children = columns.find((column) => column.parentStep.id === id)?.parallelSteps ?? [];
      await Promise.all(children.map((c) => deleteStepMutation.mutateAsync(c.id)));
      deleteStepMutation.mutate(id);
    },
    [columns, deleteStepMutation],
  );

  const setSubAgency = useCallback(
    (stepId: string, targetAgencyId: string) => {
      updateStepMutation.mutate({
        id: stepId,
        subAgencyId: targetAgencyId,
      });
    },
    [updateStepMutation],
  );

  const clearSubAgency = useCallback(
    (stepId: string) => {
      updateStepMutation.mutate({
        id: stepId,
        subAgencyId: null,
      });
    },
    [updateStepMutation],
  );

  const reorderStep = useCallback(
    async (stepId: string, newIndex: number) => {
      const updates = buildReorderUpdates(topLevel, stepId, newIndex);
      if (updates.length === 0) return;
      await Promise.all(updates.map((update) => updateStepMutation.mutateAsync(update)));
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
    setSubAgency,
    clearSubAgency,
    reorderStep,
    isPending: createStepMutation.isPending || updateStepMutation.isPending || deleteStepMutation.isPending,
  };
}
