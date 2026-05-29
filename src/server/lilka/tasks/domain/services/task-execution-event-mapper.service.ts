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
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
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
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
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
      returnToStepId: step.returnToStepId ?? undefined,
    };
  }

  private errorToString(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return JSON.stringify(error);
  }
}
