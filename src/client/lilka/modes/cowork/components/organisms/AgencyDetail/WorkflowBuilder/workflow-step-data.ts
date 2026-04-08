import type { UpdateStepInput } from '@/server/modules/lilka/steps/inbound/dtos/step.dtos';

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
  isQualityGate?: boolean;
  returnToStepId?: string;
  maxRetries?: number;
}

interface StepLike {
  id: string;
  name: string;
  description?: string | null;
  order?: number | null;
  agent?: { id?: string | null } | null;
  agentId?: string | null;
  subAgency?: { id?: string | null } | null;
  subAgencyId?: string | null;
  parent?: { id?: string | null } | null;
  parentId?: string | null;
  numberOfReexecutions?: number | null;
  isQualityGate?: boolean | null;
  returnToStepId?: string | null;
  maxRetries?: number | null;
}

export function toStepData(raw: StepLike): StepData {
  return {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? undefined,
    order: raw.order ?? 0,
    agentId: raw.agent?.id ?? raw.agentId ?? undefined,
    subAgencyId: raw.subAgency?.id ?? raw.subAgencyId ?? undefined,
    parentId: raw.parent?.id ?? raw.parentId ?? undefined,
    numberOfReexecutions: raw.numberOfReexecutions ?? undefined,
    isQualityGate: raw.isQualityGate ?? undefined,
    returnToStepId: raw.returnToStepId ?? undefined,
    maxRetries: raw.maxRetries ?? undefined,
  };
}

export function buildWorkflowColumns(steps: StepData[]): WorkflowColumn[] {
  const topLevel = steps.filter((step) => !step.parentId).sort((a, b) => a.order - b.order);
  const childMap = new Map<string, StepData[]>();

  for (const step of steps) {
    if (!step.parentId) continue;
    const siblings = childMap.get(step.parentId) ?? [];
    siblings.push(step);
    childMap.set(step.parentId, siblings);
  }

  return topLevel.map((step) => ({
    parentStep: step,
    parallelSteps: childMap.get(step.id) ?? [],
  }));
}

export function buildReorderUpdates(
  topLevelSteps: StepData[],
  stepId: string,
  newIndex: number,
): Array<Pick<UpdateStepInput, 'id' | 'order'>> {
  const oldIndex = topLevelSteps.findIndex((step) => step.id === stepId);
  if (oldIndex === -1 || oldIndex === newIndex) {
    return [];
  }

  const reordered = [...topLevelSteps];
  const [moved] = reordered.splice(oldIndex, 1);
  reordered.splice(newIndex, 0, moved);

  return reordered
    .map((step, index) => ({ id: step.id, order: index, previousOrder: step.order }))
    .filter((step) => step.previousOrder !== step.order)
    .map(({ id, order }) => ({ id, order }));
}
