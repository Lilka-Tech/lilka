import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import type { ExecutableAgencyStep } from '../../domain/use-cases/types';
import type { PendingResumeRoute, StepExecutionRecord } from '../types/task.types';

export type ExecutionCheckpoint = {
  stepIndex: number;
  input: string;
  pendingFinalLabel?: AgencyOutcomeLabel;
  pendingTerminalWalkthrough?: string | null;
  pendingHandoffArtifacts?: readonly string[] | null;
  consumedResumeRoute?: boolean;
};

function flattenStepTree(step: ExecutableAgencyStep): ExecutableAgencyStep[] {
  const result: ExecutableAgencyStep[] = [step];
  for (const child of step.parallelChildren ?? []) {
    result.push(...flattenStepTree(child));
  }
  return result;
}

/** Root index whose subtree contains `stepId` (sub-agency / parallel child visits). */
export function findRootStepIndexContainingStepId(roots: ExecutableAgencyStep[], stepId: string): number {
  return roots.findIndex((root) => flattenStepTree(root).some((step) => step.id === stepId));
}

export function resolveExecutionCheckpoint(
  steps: ExecutableAgencyStep[],
  records: StepExecutionRecord[],
  taskInput: string,
  options: {
    entryStepId: string;
    resumeStepId?: string | null;
    currentAgencyId?: string | null;
    invocationDepth?: number;
    pendingResumeRoute?: PendingResumeRoute | null;
  },
): ExecutionCheckpoint {
  const initialIndex = steps.findIndex((step) => step.id === options.entryStepId);
  if (initialIndex < 0) throw new Error(`Agency entry step ${options.entryStepId} is not available for execution.`);

  const resumeRoute = options.pendingResumeRoute;
  if (resumeRoute) {
    const depth = options.invocationDepth ?? 0;
    const isTargetLevel = resumeRoute.invocationPath.length === depth && (!options.currentAgencyId || resumeRoute.agencyId === options.currentAgencyId);
    if (isTargetLevel) {
      const targetIndex = steps.findIndex((step) => step.id === resumeRoute.targetStepId);
      if (targetIndex >= 0) {
        return {
          stepIndex: targetIndex,
          input: resumeRoute.input,
          pendingFinalLabel: resumeRoute.label,
          pendingTerminalWalkthrough: resumeRoute.walkthrough ?? null,
          pendingHandoffArtifacts: resumeRoute.artifacts ?? null,
          consumedResumeRoute: true,
        };
      }
    } else if (depth < resumeRoute.invocationPath.length) {
      const wrapperScope = resumeRoute.invocationPath[depth];
      const wrapperIndex = steps.findIndex((step) => step.id === wrapperScope.wrapperStepId);
      if (wrapperIndex >= 0) {
        const wrapperRecord = [...records]
          .reverse()
          .find((record) => record.stepId === wrapperScope.wrapperStepId && record.visitId === wrapperScope.wrapperVisitId);
        return {
          stepIndex: wrapperIndex,
          input: wrapperRecord?.input ?? taskInput,
        };
      }
    }
  }

  if (records.length === 0) {
    return { stepIndex: initialIndex >= 0 ? initialIndex : 0, input: taskInput };
  }

  const running = records.filter((record) => record.status === 'running');
  if (running.length > 0) {
    const lastRunning = running[running.length - 1];
    const directIndex = steps.findIndex((step) => step.id === lastRunning.stepId);
    const runningRoot = [...running].reverse().find((record) => steps.some((step) => step.id === record.stepId));
    const runningRootIndex = runningRoot ? steps.findIndex((step) => step.id === runningRoot.stepId) : -1;
    const nestedRootIndex = directIndex < 0 ? findRootStepIndexContainingStepId(steps, lastRunning.stepId) : -1;
    const rootIds = new Set(steps.map((step) => step.id));
    const hasInnerVisits = records.some((record) => !rootIds.has(record.stepId));
    const subAgencyWrapperIndex =
      directIndex < 0 && runningRootIndex < 0 && hasInnerVisits
        ? steps.findIndex((step) => step.subAgency?.id && records.some((record) => !rootIds.has(record.stepId)))
        : -1;
    const resumeIndex = options.resumeStepId ? steps.findIndex((step) => step.id === options.resumeStepId) : -1;
    const stepIndex =
      directIndex >= 0
        ? directIndex
        : runningRootIndex >= 0
          ? runningRootIndex
          : nestedRootIndex >= 0
            ? nestedRootIndex
            : subAgencyWrapperIndex >= 0
              ? subAgencyWrapperIndex
              : resumeIndex >= 0
                ? resumeIndex
                : initialIndex >= 0
                  ? initialIndex
                  : 0;
    return {
      stepIndex,
      input: lastRunning.input,
    };
  }

  const completed = records.filter((record) => record.status === 'completed');
  if (completed.length === 0) return { stepIndex: initialIndex, input: taskInput };

  const lastCompleted = [...completed].sort((left, right) => {
    const leftTime = Date.parse(left.completedAt ?? left.startedAt ?? '');
    const rightTime = Date.parse(right.completedAt ?? right.startedAt ?? '');
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
    return 0;
  })[completed.length - 1];

  const resumeIndex = options.resumeStepId ? steps.findIndex((step) => step.id === options.resumeStepId) : -1;
  const lastIndex = steps.findIndex((step) => step.id === lastCompleted.stepId);
  return { stepIndex: resumeIndex >= 0 ? resumeIndex : lastIndex >= 0 ? lastIndex : initialIndex, input: lastCompleted.output ?? taskInput };
}

export function shouldPreserveTaskProgress(task: { completedStepIds?: string[] | null; stepExecutions?: StepExecutionRecord[] | null }): boolean {
  return (task.completedStepIds?.length ?? 0) > 0 || (task.stepExecutions?.length ?? 0) > 0;
}

export function stripStaleRunningStepExecutions(records: StepExecutionRecord[]): StepExecutionRecord[] {
  return records.filter((record) => record.status !== 'running');
}
