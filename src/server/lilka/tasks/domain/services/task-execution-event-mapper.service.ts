import { Injectable } from '@nestjs/common';
import type { TaskExecutionEvent } from '../dtos/task-execution.dto';
import type { ExecutableAgencyStep, QualityGateResult } from '../use-cases/types';

@Injectable()
export class TaskExecutionEventMapper {
  stepStarted(taskId: string, step: ExecutableAgencyStep, attempt: number): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.started',
      type: 'step-start',
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      attempt,
      maxRetries: step.maxRetries ?? undefined,
      allowedNextStepIds: step.allowedNextStepIds ?? undefined,
    };
  }

  stepCompleted(taskId: string, step: ExecutableAgencyStep, attempt: number): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.completed',
      type: 'step-done',
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      attempt,
      maxRetries: step.maxRetries ?? undefined,
      allowedNextStepIds: step.allowedNextStepIds ?? undefined,
    };
  }

  stepFailed(taskId: string, step: ExecutableAgencyStep, attempt: number, error: unknown): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.failed',
      type: 'error',
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      attempt,
      error: this.errorToString(error),
    };
  }

  stepWaitingHuman(taskId: string, step: ExecutableAgencyStep, attempt: number): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.waiting_human',
      type: 'step-waiting-human',
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: 'Human Reviewer',
      attempt,
      allowedNextStepIds: step.allowedNextStepIds ?? undefined,
    };
  }

  qualityGateResult(
    taskId: string,
    step: ExecutableAgencyStep,
    result: QualityGateResult,
    attempt: number,
  ): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.quality_gate.result',
      type: 'quality-gate-result',
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      passed: result.passed,
      feedback: result.feedback,
      attempt,
      maxRetries: step.maxRetries ?? 3,
      allowedNextStepIds: step.allowedNextStepIds ?? undefined,
    };
  }

  private errorToString(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return JSON.stringify(error);
  }
}
