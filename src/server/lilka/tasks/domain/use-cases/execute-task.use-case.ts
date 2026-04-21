import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import { AgencyContract } from '../contracts/agency.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskProgressMapperContract } from '../contracts/task-progress-mapper.contract';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { TaskProgressChunk } from '../types/task-progress-chunk.type';
import { TaskStreamService } from '../services/task-stream.service';

class TaskCancelledError extends Error {
  constructor() {
    super('Task cancelled by user');
    this.name = 'TaskCancelledError';
  }
}

@Injectable()
export class ExecuteTaskUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    @Inject(MessageContract) private readonly messageService: MessageContract,
    @Inject(AgencyContract) private readonly agencyService: AgencyContract,
    @Inject(EventPublisherContract) private readonly eventPublisher: EventPublisherContract,
    private readonly stream: TaskStreamService,
    @Inject(TaskProgressMapperContract) private readonly taskProgressChunkMapper: TaskProgressMapperContract,
  ) {}

  async execute(taskId: string): Promise<void> {
    this.logger.info(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'pending') {
      this.logger.info(`completed`);
      return;
    }

    await this.updateStatus(task, 'running');
    const startedAt = Date.now();
    const usage = { tokensIn: 0, tokensOut: 0 };
    let terminalChunk: TaskProgressChunk = { taskId: task.id, type: 'done' };

    try {
      const output = await this.runExecution(task, usage);

      await this.updateStatus(task, 'completed', output);
      await this.repo.updateExecutionMetrics(task.id, {
        tokensIn: usage.tokensIn || null,
        tokensOut: usage.tokensOut || null,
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

  private async runExecution(task: TaskEntity, usage: { tokensIn: number; tokensOut: number }): Promise<string> {
    if (!task.agencyId) throw new Error(`Task ${task.id} has no agencyId`);

    const [agency, agencyErr] = await this.agencyService.queryAgencyById(task.agencyId);
    if (agencyErr || !agency) throw new Error(`Agency ${task.agencyId} not found`);

    const steps = [...agency.steps].sort((a, b) => a.order - b.order);
    let currentInput = task.input;

    for (const step of steps) {
      if (!step.agent) continue;
      // Cooperative cancellation: between steps, re-read the status and bail
      // out if the user cancelled. Cancellation mid-step is not supported
      // (TODO: thread an AbortSignal into messageService.generateStream).
      const fresh = await this.repo.findById(task.id);
      if (fresh?.status === 'cancelled') {
        this.logger.info(`task ${task.id} cancelled mid-run, stopping`);
        throw new TaskCancelledError();
      }
      currentInput = await this.executeStep(task.id, currentInput, step.agent.id, usage);
    }

    return currentInput;
  }

  private async executeStep(taskId: string, input: string, agentId: string, usage: { tokensIn: number; tokensOut: number }): Promise<string> {
    const stream = this.messageService.generateStream({
      taskId,
      userPrompt: input,
      agentId,
    });

    const iterator = stream[Symbol.asyncIterator]();
    let nextInput = input;
    try {
      while (true) {
        const { value, done } = await iterator.next();
        if (done) {
          nextInput = value;
          break;
        }
        this.forwardChunk(taskId, value);
        this.accumulateUsage(value, usage);
      }
    } finally {
      await iterator.return?.(nextInput);
    }
    return nextInput;
  }

  private forwardChunk(taskId: string, chunk: DomainStreamChunk) {
    if (!('type' in chunk)) return;

    const progressChunk: TaskProgressChunk | null = this.taskProgressChunkMapper.mapChunk(taskId, chunk);
    if (progressChunk) {
      this.stream.publishChunk(progressChunk);
    }
  }

  private accumulateUsage(chunk: unknown, usage: { tokensIn: number; tokensOut: number }) {
    if (!chunk || typeof chunk !== 'object' || !('type' in chunk)) return;
    const c = chunk as { type: string; usage?: { inputTokens?: number; outputTokens?: number; promptTokens?: number; completionTokens?: number } };
    if (c.type !== 'finish' || !c.usage) return;
    const tokensIn = c.usage.inputTokens ?? c.usage.promptTokens ?? 0;
    const tokensOut = c.usage.outputTokens ?? c.usage.completionTokens ?? 0;
    usage.tokensIn += tokensIn;
    usage.tokensOut += tokensOut;
  }
}
