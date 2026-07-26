import { isFinalStepKind } from '@/server/shared/constants/step-kind.constants';
import type { ExecutableAgencyStep } from '../../domain/use-cases/types';
import type { StepExecutionRecord } from '../types/task.types';
import type { StepPreparationService } from './step-preparation.service';

export type ExecutionCheckpoint = {
  stepIndex: number;
  input: string;
};

export function resolveExecutionCheckpoint(
  steps: ExecutableAgencyStep[],
  records: StepExecutionRecord[],
  taskInput: string,
  prep: Pick<StepPreparationService, 'isExecutableStep'>,
): ExecutionCheckpoint {
  const initialIndex = steps.findIndex((step) => !isFinalStepKind(step.stepKind) && prep.isExecutableStep(step));
  if (records.length === 0) {
    return { stepIndex: initialIndex >= 0 ? initialIndex : 0, input: taskInput };
  }

  const running = records.filter((record) => record.status === 'running');
  if (running.length > 0) {
    const lastRunning = running[running.length - 1];
    const stepIndex = steps.findIndex((step) => step.id === lastRunning.stepId);
    return {
      stepIndex: stepIndex >= 0 ? stepIndex : initialIndex >= 0 ? initialIndex : 0,
      input: lastRunning.input,
    };
  }

  const completed = records.filter((record) => record.status === 'completed');
  if (completed.length === 0) {
    return { stepIndex: initialIndex >= 0 ? initialIndex : 0, input: taskInput };
  }

  const lastCompleted = [...completed].sort((left, right) => {
    const leftTime = Date.parse(left.completedAt ?? left.startedAt ?? '');
    const rightTime = Date.parse(right.completedAt ?? right.startedAt ?? '');
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
    return 0;
  })[completed.length - 1];

  const lastIndex = steps.findIndex((step) => step.id === lastCompleted.stepId);
  if (lastIndex < 0) {
    return { stepIndex: initialIndex >= 0 ? initialIndex : 0, input: taskInput };
  }

  let nextIndex = lastIndex + 1;
  while (nextIndex < steps.length && (isFinalStepKind(steps[nextIndex].stepKind) || !prep.isExecutableStep(steps[nextIndex]))) {
    nextIndex += 1;
  }

  if (nextIndex >= steps.length) {
    return { stepIndex: lastIndex, input: lastCompleted.output ?? taskInput };
  }

  return { stepIndex: nextIndex, input: lastCompleted.output ?? taskInput };
}

export function shouldPreserveTaskProgress(task: {
  completedStepIds?: string[] | null;
  stepExecutions?: StepExecutionRecord[] | null;
}): boolean {
  return (task.completedStepIds?.length ?? 0) > 0 || (task.stepExecutions?.length ?? 0) > 0;
}

export function stripStaleRunningStepExecutions(records: StepExecutionRecord[]): StepExecutionRecord[] {
  return records.filter((record) => record.status !== 'running');
}
