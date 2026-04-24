import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SharedAgencyStep } from '@/server/shared/types/agency.type';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { AgencyContract } from '../contracts/agency.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskProgressSerializerContract } from '../contracts/task-progress-serializer.contract';
import type { TaskProgressChunk } from '../dtos/task.dto';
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
  agent: { id: string };
};

type QualityGateResult = {
  passed: boolean;
  feedback: string;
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

    const steps = [...agency.steps].filter((step): step is ExecutableAgencyStep => Boolean(step.agent?.id)).sort((a, b) => a.order - b.order);
    const stepIndexById = new Map(steps.map((step, index) => [step.id, index]));
    const attemptsByQualityGate = new Map<string, number>();
    const completedStepIds = new Set<string>();

    let currentInput = task.input;
    let stepIndex = 0;

    while (stepIndex < steps.length) {
      const step = steps[stepIndex];
      this.throwIfCancelled(task.id, abortSignal);
      // Keep the DB check so cancellation still works if the process missed an
      // in-memory abort signal, for example after a hot reload in dev.
      const fresh = await this.repo.findById(task.id);
      if (fresh?.status === 'cancelled') {
        this.logger.info(`task ${task.id} cancelled mid-run, stopping`);
        throw new TaskCancelledError();
      }

      const attempt = step.isQualityGate ? (attemptsByQualityGate.get(step.id) ?? 0) + 1 : 1;
      if (step.isQualityGate) attemptsByQualityGate.set(step.id, attempt);

      this.publishStepStart(task.id, step, attempt);
      currentInput = await this.executeStep(task.id, currentInput, step, usage, abortSignal);
      completedStepIds.add(step.id);
      await this.repo.update({ id: task.id, completedStepIds: [...completedStepIds], stepId: step.id });
      this.publishStepDone(task.id, step, attempt);

      if (step.isQualityGate) {
        const gate = this.evaluateQualityGate(currentInput);
        this.publishQualityGateResult(task.id, step, gate, attempt);
        if (!gate.passed) {
          const maxRetries = step.maxRetries ?? 3;
          if (attempt >= maxRetries) {
            throw new Error(`Quality gate "${step.name}" failed after ${maxRetries} attempt(s): ${gate.feedback}`);
          }
          const returnIndex = step.returnToStepId ? stepIndexById.get(step.returnToStepId) : undefined;
          if (returnIndex === undefined) {
            throw new Error(`Quality gate "${step.name}" failed but has no valid return step configured.`);
          }
          currentInput = this.buildRetryInput(task.input, gate.feedback, currentInput);
          stepIndex = returnIndex;
          continue;
        }
      }

      stepIndex += 1;
    }

    return currentInput;
  }

  private async executeStep(
    taskId: string,
    input: string,
    step: ExecutableAgencyStep,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
  ): Promise<string> {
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
}
