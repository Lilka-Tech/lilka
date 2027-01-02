import { Injectable } from '@nestjs/common';
import type { ExecutableAgencyStep, ExecutionRuntime } from '../../domain/use-cases/types';
import type { StepExecutionRecord } from '../types/task.types';
import { TaskAbortRegistryService } from './task-abort-registry.service';
import { TaskProgressPublisher } from './task-progress-publisher.service';

@Injectable()
export class StepStateManager {
  constructor(
    private readonly progressPublisher: TaskProgressPublisher,
    private readonly abortRegistry: TaskAbortRegistryService,
  ) {}

  async completeStep(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, output: string, attempt: number, visitId?: string): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    if (existing && existing.status !== 'running' && existing.status !== 'waiting_human' && existing.status !== 'completed') return;
    const alreadyCompleted = existing?.status === 'completed';
    runtime.completedStepIds.add(step.id);
    this.upsertStepExecution(runtime.stepExecutions, {
      ...(existing ?? this.toRunningStepExecution(step, input, attempt, visitId, runtime.invocationPath)),
      output,
      status: 'completed',
      completedAt: existing?.completedAt ?? new Date().toISOString(),
    });
    await runtime.persist({
      completedStepIds: [...runtime.completedStepIds],
      stepId: step.id,
      stepExecutions: runtime.stepExecutions,
    });
    if (!alreadyCompleted) await this.progressPublisher.publishStepDone(runtime.task.id, step, attempt);
    this.abortRegistry.refreshTimeout(runtime.task.id);
  }

  async failStep(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, attempt: number, error: unknown): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    if (existing && existing.status !== 'running') return;
    runtime.completedStepIds.delete(step.id);
    this.upsertStepExecution(runtime.stepExecutions, {
      ...(existing ?? this.toRunningStepExecution(step, input, attempt, undefined, runtime.invocationPath)),
      output: error instanceof Error ? error.message : String(error),
      status: 'failed',
      completedAt: new Date().toISOString(),
    });
    await runtime.persist({ completedStepIds: [...runtime.completedStepIds], stepId: step.id, stepExecutions: runtime.stepExecutions });
    await this.progressPublisher.publishStepFailed(runtime.task.id, step, attempt, error);
  }

  async markQualityGateValidation(
    runtime: ExecutionRuntime,
    step: ExecutableAgencyStep,
    attempt: number,
    passed: boolean,
    feedback: string,
    walkthrough?: string | null,
  ): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    if (!existing) return;
    existing.validation = {
      status: passed ? 'approved' : 'changes_requested',
      feedback,
      updatedAt: new Date().toISOString(),
    };
    const cleanWalkthrough = typeof walkthrough === 'string' ? walkthrough.trim() : '';
    if (passed && cleanWalkthrough) {
      existing.walkthrough = cleanWalkthrough;
    }
    await runtime.persist({ stepExecutions: runtime.stepExecutions });
  }

  updateLastCompletedStepOutput(stepExecutions: StepExecutionRecord[], output: string): void {
    for (let index = stepExecutions.length - 1; index >= 0; index -= 1) {
      if (stepExecutions[index].status !== 'completed') continue;
      stepExecutions[index] = { ...stepExecutions[index], output };
      return;
    }
  }

  async markStepRunning(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, attempt: number, visitId?: string): Promise<void> {
    this.upsertStepExecution(runtime.stepExecutions, this.toRunningStepExecution(step, input, attempt, visitId, runtime.invocationPath));
    await runtime.persist({ stepId: step.id, stepExecutions: runtime.stepExecutions });
  }

  async updateRunningStepInput(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, attempt: number): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    if (!existing || existing.status !== 'running') return;
    existing.input = input;
    await runtime.persist({ stepId: step.id, stepExecutions: runtime.stepExecutions });
  }

  async markStepWaitingHuman(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, attempt: number, visitId?: string): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    this.upsertStepExecution(runtime.stepExecutions, {
      ...(existing ?? this.toRunningStepExecution(step, input, attempt, visitId, runtime.invocationPath)),
      status: 'waiting_human',
    });
    await runtime.persist({ stepId: step.id, stepExecutions: runtime.stepExecutions });
    await this.progressPublisher.publishStepWaitingHuman(runtime.task.id, step, attempt);
  }

  async markWrapperWaitingHuman(runtime: ExecutionRuntime, step: ExecutableAgencyStep, attempt: number): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    if (!existing) return;
    this.upsertStepExecution(runtime.stepExecutions, { ...existing, status: 'waiting_human' });
    await runtime.persist({ stepExecutions: runtime.stepExecutions });
  }

  toRunningStepExecution(
    step: ExecutableAgencyStep,
    input: string,
    attempt: number,
    visitId?: string,
    invocationPath: import('../types/task.types').AgencyInvocationScope[] = [],
  ): StepExecutionRecord {
    return {
      visitId,
      agencyId: step.agencyId ?? null,
      invocationPath: invocationPath.map((scope) => ({ ...scope })),
      stepId: step.id,
      stepName: step.name,
      parentStepId: step.parentId ?? null,
      agentId: step.agent?.id ?? null,
      agentName: step.agent?.name ?? step.subAgency?.name ?? null,
      input,
      output: null,
      status: 'running',
      attempt,
      startedAt: new Date().toISOString(),
      validation: { status: 'pending' },
    };
  }

  upsertStepExecution(records: StepExecutionRecord[], next: StepExecutionRecord): void {
    const index = records.findIndex((record) => record.stepId === next.stepId && (record.attempt ?? 1) === (next.attempt ?? 1));
    if (index === -1) {
      records.push(next);
      return;
    }
    records[index] = { ...records[index], ...next, validation: records[index].validation ?? next.validation };
  }

  findStepExecution(records: StepExecutionRecord[], stepId: string, attempt: number): StepExecutionRecord | undefined {
    return records.find((record) => record.stepId === stepId && (record.attempt ?? 1) === attempt);
  }
}
