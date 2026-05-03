import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SharedAgencyStep } from '@/server/shared/types/agency.type';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { AgencyContract } from '../contracts/agency.contract';
import { AgencyVersionQueryContract } from '../contracts/agency-version-query.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskProgressSerializerContract } from '../contracts/task-progress-serializer.contract';
import type { AgentVersionSnapshot, StepExecutionRecord, TaskProgressChunk, TaskUpdatePayload } from '../dtos/task.dto';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskStreamService } from '../services/task-stream.service';

class TaskCancelledError extends Error {
  constructor() {
    super('Task cancelled by user');
    this.name = 'TaskCancelledError';
  }
}

class TaskTimedOutError extends Error {
  constructor() {
    super('Task execution timed out');
    this.name = 'TaskTimedOutError';
  }
}

type ExecutableAgencyStep = SharedAgencyStep & {
  agent?: { id: string; name?: string | null } | null;
  subAgency?: { id: string; name?: string | null } | null;
  parentId?: string | null;
  numberOfReexecutions?: number | null;
  parallelChildren?: ExecutableAgencyStep[];
};

type QualityGateResult = {
  passed: boolean;
  feedback: string;
};

type QualityGateBypass = {
  stepName: string;
  attempt: number;
  maxRetries: number;
  feedback: string;
};

type StepRunResult = {
  output: string;
  attempt: number;
};

type ParallelBranchResult = { ok: true; step: ExecutableAgencyStep; output: string } | { ok: false; step: ExecutableAgencyStep; error: unknown };

type ExecutionRuntime = {
  task: TaskEntity;
  usage: { tokensIn: number; tokensOut: number; costUsd: number | null };
  abortSignal: AbortSignal;
  abortTask: () => void;
  completedStepIds: Set<string>;
  stepExecutions: StepExecutionRecord[];
  attemptsByStep: Map<string, number>;
  persist: (input: Omit<TaskUpdatePayload, 'id'>) => Promise<TaskEntity | null>;
  agencyStack: string[];
};

@Injectable()
export class ExecuteTaskUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly messageService: MessageContract,
    private readonly agencyService: AgencyContract,
    private readonly eventPublisher: EventPublisherContract,
    private readonly abortRegistry: TaskAbortRegistryService,
    private readonly stream: TaskStreamService,
    private readonly taskProgressSerializer: TaskProgressSerializerContract,
    private readonly agencyVersionQuery?: AgencyVersionQueryContract,
  ) {}

  async execute(taskId: string): Promise<void> {
    this.logger.info(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'pending') {
      this.logger.info(`completed`);
      return;
    }

    await this.updateStatus(task, 'running');
    const abortController = this.abortRegistry.register(task.id);
    const startedAt = Date.now();
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null as number | null };
    let terminalChunk: TaskProgressChunk = { taskId: task.id, type: 'done' };

    try {
      const output = await this.runExecution(task, usage, abortController.signal);

      await this.updateStatus(task, 'completed', output);
      await this.repo.updateExecutionMetrics(task.id, {
        tokensIn: usage.tokensIn || null,
        tokensOut: usage.tokensOut || null,
        costUsd: usage.costUsd,
        durationMs: Date.now() - startedAt,
      });

      this.eventPublisher.publish('task.completed', {
        taskId: task.id,
        agencyId: task.agencyId,
      });
    } catch (err) {
      if (err instanceof TaskCancelledError) {
        // Cancel was triggered mid-run. CancelTaskUseCase already flipped the
        // DB status, but we refresh the stream so subscribers see it.
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          this.eventPublisher.publish('task.updated', refreshed);
          this.stream.publish(refreshed);
        }
        this.logger.info(`Task ${task.id} cancelled`);
        terminalChunk = { taskId: task.id, type: 'done' };
      } else {
        const errorMessage = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Task ${task.id} failed: ${errorMessage}`);

        try {
          await this.updateStatus(task, 'failed');
        } catch (updateErr) {
          this.logger.error(`Failed to update task ${task.id} status to failed: ${updateErr}`);
        }

        this.eventPublisher.publish('task.failed', {
          taskId: task.id,
          error: String(err),
        });
        terminalChunk = {
          taskId: task.id,
          type: 'error',
          text: err instanceof Error ? err.message : String(err),
        };
      }
    } finally {
      // Signals end-of-stream to consumers of `subscribeToProgress(taskId)`.
      // Emitted for both success (type: 'done') and failure (type: 'error')
      // so callers can break out of their async-iterator loop.
      this.stream.publishChunk(terminalChunk);
      this.abortRegistry.unregister(task.id);
    }
    this.logger.info(`completed`);
  }

  private async updateStatus(task: TaskEntity, status: TaskEntity['status'], output?: string | null): Promise<void> {
    this.logger.info(`input=taskId="${task.id}", status="${status}"`);
    task.status = status;
    if (output !== undefined) {
      task.output = output;
    }
    await this.repo.updateExecutionState(task.id, status, output);

    const refreshed = await this.repo.findById(task.id);
    if (refreshed) {
      this.eventPublisher.publish('task.updated', refreshed);
      this.stream.publish(refreshed);
    }
    this.logger.info(`completed`);
  }

  private async runExecution(
    task: TaskEntity,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
  ): Promise<string> {
    if (!task.agencyId) throw new Error(`Task ${task.id} has no agencyId`);

    const [agency, agencyErr] = await this.agencyService.queryAgencyById(task.agencyId);
    if (agencyErr || !agency) throw new Error(`Agency ${task.agencyId} not found`);

    const completedStepIds = new Set<string>();
    const stepExecutions = [...(task.stepExecutions ?? [])];
    let writeQueue = Promise.resolve<TaskEntity | null>(null);
    const persist = (input: Omit<TaskUpdatePayload, 'id'>): Promise<TaskEntity | null> => {
      const payload = this.snapshotTaskUpdatePayload(task.id, input);
      const next = writeQueue.catch(() => null).then(() => this.persistTaskUpdate(payload));
      writeQueue = next;
      return next;
    };

    const steps = this.prepareExecutableSteps(agency.steps ?? []);
    const rootSteps = this.rootExecutableSteps(steps);
    await this.persistVersionSnapshot(task.id, agency.id, this.flattenSteps(rootSteps));

    const runtime: ExecutionRuntime = {
      task,
      usage,
      abortSignal,
      abortTask: () => this.abortRegistry.abort(task.id),
      completedStepIds,
      stepExecutions,
      attemptsByStep: this.initializeAttemptCounters(stepExecutions),
      persist,
      agencyStack: [agency.id],
    };

    const { output, bypasses } = await this.executeStepSequence(runtime, rootSteps, task.input, task.input);

    const finalOutput = this.appendBypassSummary(output, bypasses);
    if (bypasses.length > 0) {
      this.updateLastCompletedStepOutput(stepExecutions, finalOutput);
      await persist({ stepExecutions });
    }
    return finalOutput;
  }

  private snapshotTaskUpdatePayload(taskId: string, input: Omit<TaskUpdatePayload, 'id'>): TaskUpdatePayload {
    return {
      id: taskId,
      ...input,
      completedStepIds: input.completedStepIds ? [...input.completedStepIds] : undefined,
      stepExecutions: input.stepExecutions
        ? input.stepExecutions.map((record) => ({ ...record, validation: record.validation ? { ...record.validation } : undefined }))
        : undefined,
      agentVersions: input.agentVersions ? input.agentVersions.map((record) => ({ ...record })) : undefined,
    };
  }

  private async persistTaskUpdate(input: TaskUpdatePayload): Promise<TaskEntity | null> {
    const refreshed = await this.repo.update(input);
    if (refreshed) {
      this.eventPublisher.publish('task.updated', refreshed);
      this.stream.publish(refreshed);
    }
    return refreshed;
  }

  private async executeStepSequence(
    runtime: ExecutionRuntime,
    steps: ExecutableAgencyStep[],
    initialInput: string,
    originalInput: string,
  ): Promise<{ output: string; bypasses: QualityGateBypass[] }> {
    const stepIndexById = new Map(steps.map((step, index) => [step.id, index]));
    const qualityGateBypasses: QualityGateBypass[] = [];
    let currentInput = initialInput;
    let stepIndex = 0;

    while (stepIndex < steps.length) {
      const step = steps[stepIndex];
      await this.ensureTaskCanContinue(runtime);

      const result = await this.executePlannedStep(runtime, currentInput, step);
      currentInput = result.output;

      if (step.isQualityGate) {
        const gate = this.evaluateQualityGate(currentInput);
        await this.markQualityGateValidation(runtime, step, result.attempt, gate);
        this.publishQualityGateResult(runtime.task.id, step, gate, result.attempt);
        if (!gate.passed) {
          const maxRetries = step.maxRetries ?? 3;
          if (result.attempt >= maxRetries) {
            qualityGateBypasses.push({
              stepName: step.name,
              attempt: result.attempt,
              maxRetries,
              feedback: gate.feedback,
            });
            currentInput = this.buildBypassInput(originalInput, gate.feedback, currentInput, step.name, result.attempt, maxRetries);
            stepIndex += 1;
            continue;
          }
          const returnIndex = step.returnToStepId ? stepIndexById.get(step.returnToStepId) : undefined;
          if (returnIndex === undefined) {
            throw new Error(`Quality gate "${step.name}" failed but has no valid return step configured.`);
          }
          currentInput = this.buildRetryInput(originalInput, gate.feedback, currentInput);
          stepIndex = returnIndex;
          continue;
        }
      }

      stepIndex += 1;
    }

    return { output: currentInput, bypasses: qualityGateBypasses };
  }

  private async executePlannedStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    if (step.parallelChildren?.length) {
      return this.executeParallelStep(runtime, input, step);
    }
    if (step.subAgency?.id) {
      return this.executeSubAgencyStep(runtime, input, step);
    }
    if (step.agent?.id) {
      return this.executeAgentStepWithRepeats(runtime, input, step);
    }
    throw new Error(`Step "${step.name}" has no executable agent, sub-agency, or parallel children.`);
  }

  private async executeParallelStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    await this.startStepExecution(runtime, step, input, attempt);
    const children = [...(step.parallelChildren ?? [])].filter((child) => this.isExecutableStep(child)).sort((a, b) => a.order - b.order);
    try {
      const results = await Promise.all(children.map((child) => this.executeParallelChild(runtime, input, child)));
      const failed = this.firstParallelFailure(results);
      if (failed) throw failed.error;
      const output = this.combineParallelOutputs(step, results);
      await this.completeStepExecution(runtime, step, input, output, attempt);
      return { output, attempt };
    } catch (error) {
      await this.failStepExecution(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeParallelChild(runtime: ExecutionRuntime, input: string, child: ExecutableAgencyStep): Promise<ParallelBranchResult> {
    try {
      return { ok: true, step: child, output: (await this.executePlannedStep(runtime, input, child)).output };
    } catch (error) {
      runtime.abortTask();
      return { ok: false, step: child, error };
    }
  }

  private firstParallelFailure(results: ParallelBranchResult[]): Extract<ParallelBranchResult, { ok: false }> | null {
    return (
      results.find((result): result is Extract<ParallelBranchResult, { ok: false }> => !result.ok && !(result.error instanceof TaskCancelledError)) ??
      results.find((result): result is Extract<ParallelBranchResult, { ok: false }> => !result.ok) ??
      null
    );
  }

  private async executeSubAgencyStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const subAgencyId = step.subAgency?.id;
    if (!subAgencyId) throw new Error(`Step "${step.name}" has no sub-agency configured.`);
    if (runtime.agencyStack.includes(subAgencyId)) {
      throw new Error(`Sub-agency cycle detected while executing "${step.name}".`);
    }

    const attempt = this.nextAttempt(runtime, step.id);
    await this.startStepExecution(runtime, step, input, attempt);

    try {
      const [agency, agencyErr] = await this.agencyService.queryAgencyById(subAgencyId);
      if (agencyErr || !agency) throw new Error(`Sub-agency ${subAgencyId} not found`);
      const subSteps = this.rootExecutableSteps(this.prepareExecutableSteps(agency.steps ?? []));
      runtime.agencyStack.push(subAgencyId);
      const { output, bypasses } = await this.executeStepSequence(runtime, subSteps, input, input);
      runtime.agencyStack.pop();
      const finalOutput = this.appendBypassSummary(output, bypasses);
      await this.completeStepExecution(runtime, step, input, finalOutput, attempt);
      return { output: finalOutput, attempt };
    } catch (error) {
      if (runtime.agencyStack.at(-1) === subAgencyId) runtime.agencyStack.pop();
      await this.failStepExecution(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeAgentStepWithRepeats(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const repeatCount = step.isQualityGate ? 1 : this.executionCount(step);
    let currentInput = input;
    let lastAttempt = 0;

    for (let repeat = 0; repeat < repeatCount; repeat += 1) {
      await this.ensureTaskCanContinue(runtime);
      const attempt = this.nextAttempt(runtime, step.id);
      lastAttempt = attempt;
      await this.startStepExecution(runtime, step, currentInput, attempt);
      try {
        const output = await this.executeAgentStep(runtime.task.id, currentInput, step, runtime.usage, runtime.abortSignal);
        await this.completeStepExecution(runtime, step, currentInput, output, attempt);
        currentInput = output;
      } catch (error) {
        await this.failStepExecution(runtime, step, currentInput, attempt, error);
        throw error;
      }
    }

    return { output: currentInput, attempt: lastAttempt };
  }

  private async startStepExecution(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, attempt: number): Promise<void> {
    this.publishStepStart(runtime.task.id, step, attempt);
    this.upsertStepExecution(runtime.stepExecutions, this.toRunningStepExecution(step, input, attempt));
    await runtime.persist({ stepId: step.id, stepExecutions: runtime.stepExecutions });
  }

  private async completeStepExecution(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, output: string, attempt: number): Promise<void> {
    runtime.completedStepIds.add(step.id);
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    this.upsertStepExecution(runtime.stepExecutions, {
      ...(existing ?? this.toRunningStepExecution(step, input, attempt)),
      output,
      status: 'completed',
      completedAt: new Date().toISOString(),
    });
    await runtime.persist({
      completedStepIds: [...runtime.completedStepIds],
      stepId: step.id,
      stepExecutions: runtime.stepExecutions,
    });
    this.publishStepDone(runtime.task.id, step, attempt);
  }

  private async failStepExecution(runtime: ExecutionRuntime, step: ExecutableAgencyStep, input: string, attempt: number, error: unknown): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    this.upsertStepExecution(runtime.stepExecutions, {
      ...(existing ?? this.toRunningStepExecution(step, input, attempt)),
      output: error instanceof Error ? error.message : String(error),
      status: 'failed',
      completedAt: new Date().toISOString(),
    });
    await runtime.persist({ stepId: step.id, stepExecutions: runtime.stepExecutions });
  }

  private async markQualityGateValidation(runtime: ExecutionRuntime, step: ExecutableAgencyStep, attempt: number, gate: QualityGateResult): Promise<void> {
    const existing = this.findStepExecution(runtime.stepExecutions, step.id, attempt);
    if (!existing) return;
    existing.validation = {
      status: gate.passed ? 'approved' : 'changes_requested',
      feedback: gate.feedback,
      updatedAt: new Date().toISOString(),
    };
    await runtime.persist({ stepExecutions: runtime.stepExecutions });
  }

  private async ensureTaskCanContinue(runtime: ExecutionRuntime): Promise<void> {
    this.throwIfCancelled(runtime.task.id, runtime.abortSignal);
    const fresh = await this.repo.findById(runtime.task.id);
    if (fresh?.status === 'cancelled') {
      this.logger.info(`task ${runtime.task.id} cancelled mid-run, stopping`);
      throw new TaskCancelledError();
    }
  }

  private prepareExecutableSteps(rawSteps: SharedAgencyStep[]): ExecutableAgencyStep[] {
    const byId = new Map<string, ExecutableAgencyStep>();
    const ensure = (step: SharedAgencyStep): ExecutableAgencyStep => {
      const existing = byId.get(step.id);
      if (existing) {
        Object.assign(existing, step);
        existing.parallelChildren ??= [];
        return existing;
      }
      const next: ExecutableAgencyStep = { ...step, parallelChildren: [] };
      byId.set(next.id, next);
      return next;
    };

    for (const step of rawSteps) {
      const current = ensure(step);
      for (const child of step.parallelChildren ?? []) {
        const nextChild = ensure({ ...child, parentId: child.parentId ?? step.id });
        if (!current.parallelChildren?.some((item) => item.id === nextChild.id)) {
          current.parallelChildren?.push(nextChild);
        }
      }
    }

    for (const step of byId.values()) {
      if (!step.parentId) continue;
      const parent = byId.get(step.parentId);
      if (!parent) continue;
      parent.parallelChildren ??= [];
      if (!parent.parallelChildren.some((child) => child.id === step.id)) {
        parent.parallelChildren.push(step);
      }
    }

    return [...byId.values()].map((step) => ({
      ...step,
      parallelChildren: step.parallelChildren?.filter((child) => child.id !== step.id).sort((a, b) => a.order - b.order),
    }));
  }

  private rootExecutableSteps(steps: ExecutableAgencyStep[]): ExecutableAgencyStep[] {
    return steps
      .filter((step) => !step.parentId)
      .filter((step) => this.isExecutableStep(step))
      .sort((a, b) => a.order - b.order);
  }

  private flattenSteps(steps: ExecutableAgencyStep[]): ExecutableAgencyStep[] {
    const result: ExecutableAgencyStep[] = [];
    const visit = (step: ExecutableAgencyStep) => {
      result.push(step);
      for (const child of step.parallelChildren ?? []) visit(child);
    };
    for (const step of steps) visit(step);
    return result;
  }

  private isExecutableStep(step: ExecutableAgencyStep): boolean {
    return Boolean(step.agent?.id || step.subAgency?.id || step.parallelChildren?.some((child) => this.isExecutableStep(child)));
  }

  private initializeAttemptCounters(records: StepExecutionRecord[]): Map<string, number> {
    const map = new Map<string, number>();
    for (const record of records) {
      map.set(record.stepId, Math.max(map.get(record.stepId) ?? 0, record.attempt ?? 0));
    }
    return map;
  }

  private nextAttempt(runtime: ExecutionRuntime, stepId: string): number {
    const next = (runtime.attemptsByStep.get(stepId) ?? 0) + 1;
    runtime.attemptsByStep.set(stepId, next);
    return next;
  }

  private executionCount(step: ExecutableAgencyStep): number {
    const value = step.numberOfReexecutions ?? 1;
    return Math.max(1, Math.floor(value));
  }

  private combineParallelOutputs(step: ExecutableAgencyStep, results: ParallelBranchResult[]): string {
    const outputs = results.filter((result): result is Extract<ParallelBranchResult, { ok: true }> => result.ok);
    return [`Resultados paralelos de ${step.name}:`, ...outputs.map((result) => [`[${result.step.name}]`, result.output].join('\n'))].join('\n\n');
  }

  private async persistVersionSnapshot(taskId: string, agencyId: string, steps: ExecutableAgencyStep[]): Promise<void> {
    const versions = this.agencyVersionQuery ? await this.agencyVersionQuery.queryByAgency(agencyId) : [];
    const current = versions.find((version) => version.isCurrent) ?? versions[0] ?? null;
    const agentVersions: AgentVersionSnapshot[] = steps.map((step) => ({
      stepId: step.id,
      agentId: step.agent?.id ?? null,
      agentName: step.agent?.name ?? null,
      agentVersionId: null,
      agentVersionLabel: 'v1',
    }));
    await this.repo.update({
      id: taskId,
      agencyVersionId: current?.id ?? null,
      agencyVersionLabel: current?.versionLabel ?? 'draft',
      agentVersions,
    });
  }

  private toRunningStepExecution(step: ExecutableAgencyStep, input: string, attempt: number): StepExecutionRecord {
    return {
      stepId: step.id,
      stepName: step.name,
      parentStepId: step.parentId ?? null,
      agentId: step.agent?.id ?? null,
      agentName: step.agent?.name ?? step.subAgency?.name ?? null,
      agentVersionId: null,
      agentVersionLabel: step.agent?.id ? 'v1' : null,
      input,
      output: null,
      status: 'running',
      attempt,
      startedAt: new Date().toISOString(),
      validation: { status: 'pending' },
    };
  }

  private upsertStepExecution(records: StepExecutionRecord[], next: StepExecutionRecord): void {
    const index = records.findIndex((record) => record.stepId === next.stepId && (record.attempt ?? 1) === (next.attempt ?? 1));
    if (index === -1) {
      records.push(next);
      return;
    }
    records[index] = {
      ...records[index],
      ...next,
      validation: records[index].validation ?? next.validation,
    };
  }

  private findStepExecution(records: StepExecutionRecord[], stepId: string, attempt: number): StepExecutionRecord | undefined {
    return records.find((record) => record.stepId === stepId && (record.attempt ?? 1) === attempt);
  }

  private async executeAgentStep(
    taskId: string,
    input: string,
    step: ExecutableAgencyStep,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
  ): Promise<string> {
    if (!step.agent?.id) throw new Error(`Step "${step.name}" has no agent configured.`);
    const stream = this.messageService.generateStream({
      taskId,
      userPrompt: input,
      agentId: step.agent.id,
      abortSignal,
    });

    const iterator = stream[Symbol.asyncIterator]();
    let nextInput = input;
    try {
      while (true) {
        this.throwIfCancelled(taskId, abortSignal);
        const { value, done } = await this.nextWithAbort(iterator, taskId, abortSignal);
        if (done) {
          nextInput = value;
          break;
        }
        this.throwIfCancelled(taskId, abortSignal);
        this.forwardChunk(taskId, value, step);
        this.accumulateUsage(value, usage);
      }
    } finally {
      await this.returnWithAbort(iterator, taskId, nextInput, abortSignal);
    }
    return nextInput;
  }

  private throwIfCancelled(taskId: string, abortSignal: AbortSignal): void {
    if (abortSignal.aborted) {
      if (this.isTaskTimedOut(taskId) || this.isTimeoutAbort(abortSignal.reason)) {
        throw new TaskTimedOutError();
      }
      throw new TaskCancelledError();
    }
  }

  private nextWithAbort(
    iterator: AsyncIterator<DomainStreamChunk, string, unknown>,
    taskId: string,
    abortSignal: AbortSignal,
  ): Promise<IteratorResult<DomainStreamChunk, string>> {
    return Promise.race([iterator.next(), this.rejectOnAbort(taskId, abortSignal)]) as Promise<IteratorResult<DomainStreamChunk, string>>;
  }

  private async returnWithAbort(
    iterator: AsyncIterator<DomainStreamChunk, string, unknown>,
    taskId: string,
    value: string,
    abortSignal: AbortSignal,
  ): Promise<void> {
    if (!iterator.return) return;
    await Promise.race([
      iterator.return(value),
      this.rejectOnAbort(taskId, abortSignal).catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(resolve, 1_000)),
    ]);
  }

  private rejectOnAbort(taskId: string, abortSignal: AbortSignal): Promise<never> {
    if (abortSignal.aborted) return Promise.reject(this.toAbortError(taskId, abortSignal));
    return new Promise((_, reject) => {
      abortSignal.addEventListener('abort', () => reject(this.toAbortError(taskId, abortSignal)), { once: true });
    });
  }

  private toAbortError(taskId: string, abortSignal: AbortSignal): Error {
    return this.isTaskTimedOut(taskId) || this.isTimeoutAbort(abortSignal.reason) ? new TaskTimedOutError() : new TaskCancelledError();
  }

  private isTaskTimedOut(taskId: string): boolean {
    return this.abortRegistry.isTimedOut(taskId);
  }

  private isTimeoutAbort(reason: unknown): boolean {
    return reason instanceof DOMException ? reason.name === 'TimeoutError' : reason instanceof Error && /timeout/i.test(reason.message);
  }

  private forwardChunk(taskId: string, chunk: DomainStreamChunk, step: ExecutableAgencyStep) {
    if (!('type' in chunk)) return;

    const progressChunk: TaskProgressChunk | null = this.taskProgressSerializer.serialize(taskId, chunk);
    if (progressChunk) {
      this.stream.publishChunk({
        ...progressChunk,
        stepId: step.id,
        stepName: step.name,
        agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      });
    }
  }

  private accumulateUsage(chunk: unknown, usage: { tokensIn: number; tokensOut: number; costUsd: number | null }) {
    if (!chunk || typeof chunk !== 'object' || !('type' in chunk)) return;
    const c = chunk as {
      type: string;
      usage?: {
        inputTokens?: number;
        outputTokens?: number;
        promptTokens?: number;
        completionTokens?: number;
        totalInputTokens?: number;
        totalOutputTokens?: number;
      };
    };
    if (c.type !== 'finish' || !c.usage) return;
    const tokensIn = c.usage.inputTokens ?? c.usage.promptTokens ?? c.usage.totalInputTokens ?? 0;
    const tokensOut = c.usage.outputTokens ?? c.usage.completionTokens ?? c.usage.totalOutputTokens ?? 0;
    usage.tokensIn += tokensIn;
    usage.tokensOut += tokensOut;
  }

  private publishStepStart(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: 'step-start',
      attempt,
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
    });
  }

  private publishStepDone(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: 'step-done',
      attempt,
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
    });
  }

  private publishQualityGateResult(taskId: string, step: ExecutableAgencyStep, result: QualityGateResult, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: 'quality-gate-result',
      passed: result.passed,
      feedback: result.feedback,
      attempt,
      maxRetries: step.maxRetries ?? 3,
      returnToStepId: step.returnToStepId ?? undefined,
    });
  }

  private evaluateQualityGate(output: string): QualityGateResult {
    const text = output.trim();
    const lowered = text.toLowerCase();
    const jsonDecision = this.extractQualityGateJson(text);
    if (jsonDecision) return jsonDecision;

    const fail = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:fail|failed|reprovado|rejected|changes_required|request_changes)/i.test(text);
    const pass = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:pass|passed|aprovado|approved|ok)/i.test(text);
    const rejected = lowered.includes('changes_required') || lowered.includes('request changes') || lowered.includes('reprovado');
    const approved = lowered.includes('approved') || lowered.includes('aprovado');
    const passed = (pass || approved) && !fail && !rejected;
    return {
      passed,
      feedback: text || 'Quality gate did not produce review feedback.',
    };
  }

  private extractQualityGateJson(text: string): QualityGateResult | null {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { passed?: unknown; approved?: unknown; feedback?: unknown; status?: unknown };
      const explicitPass = typeof parsed.passed === 'boolean' ? parsed.passed : typeof parsed.approved === 'boolean' ? parsed.approved : undefined;
      if (explicitPass === undefined && typeof parsed.status !== 'string') return null;
      const status = typeof parsed.status === 'string' ? parsed.status.toLowerCase() : '';
      const passed = explicitPass ?? ['pass', 'passed', 'approved', 'aprovado', 'ok'].includes(status);
      const feedback = typeof parsed.feedback === 'string' ? parsed.feedback : text;
      return { passed, feedback };
    } catch {
      return null;
    }
  }

  private buildRetryInput(originalInput: string, feedback: string, failedReviewOutput: string): string {
    return [
      'A etapa de review reprovou a tentativa anterior.',
      '',
      'Solicitação original:',
      originalInput,
      '',
      'Feedback do review:',
      feedback,
      '',
      'Saída completa do review:',
      failedReviewOutput,
      '',
      'Retome a partir deste feedback e produza uma nova versão corrigida.',
    ].join('\n');
  }

  private buildBypassInput(originalInput: string, feedback: string, failedReviewOutput: string, stepName: string, attempt: number, maxRetries: number): string {
    return [
      'A etapa de condição atingiu o limite de retries e foi liberada por bypass.',
      '',
      `Step de condição: ${stepName}`,
      `Tentativas: ${attempt}/${maxRetries}`,
      '',
      'Solicitação original:',
      originalInput,
      '',
      'Feedback final da condição:',
      feedback,
      '',
      'Saída completa da condição:',
      failedReviewOutput,
      '',
      'Continue para o próximo passo e mantenha explícito no resultado final que houve bypass da condição.',
    ].join('\n');
  }

  private appendBypassSummary(output: string, bypasses: QualityGateBypass[]): string {
    if (bypasses.length === 0) return output;
    return [
      output,
      '',
      '---',
      'Bypass de condição aplicado:',
      ...bypasses.map(
        (bypass) =>
          `- ${bypass.stepName}: falhou ${bypass.attempt}/${bypass.maxRetries} tentativa(s) e foi liberado por bypass. Feedback final: ${bypass.feedback}`,
      ),
    ].join('\n');
  }

  private updateLastCompletedStepOutput(stepExecutions: StepExecutionRecord[], output: string): void {
    for (let index = stepExecutions.length - 1; index >= 0; index -= 1) {
      if (stepExecutions[index].status !== 'completed') continue;
      stepExecutions[index] = {
        ...stepExecutions[index],
        output,
      };
      return;
    }
  }
}
