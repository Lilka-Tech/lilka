import type { StepData } from '../WorkflowBuilder/workflow-step-data';

export const ENTRYPOINT_STEP_NAME = 'Entrypoint';
export const OUTPUT_STEP_NAME = 'Output';

export interface StepExecutionRecord {
  id?: string;
  type?: string;
  createdAt?: Date;
  input?: string;
  output?: string;
  step?: { id: string } | null;
}

export function hasStepLiveTrace(progress?: {
  text?: string;
  reasoning?: string;
  toolCalls?: unknown[];
}): boolean {
  if (!progress) return false;
  return Boolean(progress.text || progress.reasoning || progress.toolCalls?.length);
}

export function getRootSteps(steps: StepData[]): StepData[] {
  return steps.filter((step) => !step.parentId).sort((a, b) => a.order - b.order);
}

export function getChildSteps(steps: StepData[], parentId: string): StepData[] {
  return steps.filter((step) => step.parentId === parentId).sort((a, b) => a.order - b.order);
}

export function isStepExecutable(step: StepData, allSteps: StepData[]): boolean {
  if (step.agentId) return true;
  if (step.subAgencyId) return true;
  if (allSteps.some((s) => s.parentId === step.id)) return true;
  return false;
}

export function getExecutableSteps(steps: StepData[]): StepData[] {
  return getRootSteps(steps).filter(
    (s) =>
      s.name !== ENTRYPOINT_STEP_NAME &&
      s.name !== OUTPUT_STEP_NAME &&
      isStepExecutable(s, steps),
  );
}

export function getTaskStepStatus(
  stepId: string,
  rootSteps: StepData[],
  allSteps: StepData[],
  completedIds: string[],
  liveSteps: Map<string, unknown>,
  taskStatus: 'pending' | 'running' | 'completed' | 'failed',
  executions: StepExecutionRecord[] = [],
): 'completed' | 'running' | 'failed' | 'pending' {
  const hasExecution = executions.some((execution) => execution.step?.id === stepId);
  if (completedIds.includes(stepId) || (taskStatus === 'completed' && hasExecution)) {
    return 'completed';
  }
  const childSteps = getChildSteps(allSteps, stepId);
  const hasRunningChild = childSteps.some((step) => liveSteps.has(step.id));
  const hasCompletedChild = childSteps.some(
    (step) =>
      completedIds.includes(step.id) ||
      (taskStatus === 'completed' && executions.some((execution) => execution.step?.id === step.id)),
  );
  if (liveSteps.has(stepId) || hasRunningChild) {
    return taskStatus === 'failed' ? 'failed' : 'running';
  }

  const currentRootStep = rootSteps.find((step) => !completedIds.includes(step.id));
  const isCurrentRootStep = currentRootStep?.id === stepId;

  if (isCurrentRootStep && (taskStatus === 'running' || hasCompletedChild)) return 'running';
  if (isCurrentRootStep && taskStatus === 'failed') return 'failed';
  return 'pending';
}

export function findStepExecution(
  executions: StepExecutionRecord[],
  stepId: string,
): StepExecutionRecord | undefined {
  return executions.find((execution) => execution.step?.id === stepId);
}
