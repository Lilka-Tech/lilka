import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export function buildStepsById(steps: StepResponse[]): Map<string, StepResponse> {
  return new Map(steps.map((step) => [step.id, step]));
}

/** Parallel children collapsed into a parent container are not drawn as separate flow nodes. */
export function isFlowCollapsedParallelChild(stepId: string, stepsById: Map<string, StepResponse>): boolean {
  const step = stepsById.get(stepId);
  if (!step?.parentId) return false;
  const parent = stepsById.get(step.parentId);
  if (!parent) return false;
  return !parent.agentId && !parent.subAgencyId;
}

/** Steps that render as their own node in the agency flow graph. */
export function getFlowVisibleSteps(steps: StepResponse[]): StepResponse[] {
  const stepsById = buildStepsById(steps);
  return steps.filter((step) => !isFlowCollapsedParallelChild(step.id, stepsById));
}
