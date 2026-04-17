import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import { AgencyContract } from '../contracts/agency.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskProgressMapperContract } from '../contracts/task-progress-mapper.contract';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { type TaskProgressChunk, TaskStreamService } from '../services/task-stream.service';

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

    try {
      const output = await this.runExecution(task);

      await this.updateStatus(task, 'completed', output);

      this.eventPublisher.publish('task.completed', {
        taskId: task.id,
        agencyId: task.agencyId,
      });
    } catch (err) {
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

  private async runExecution(task: TaskEntity): Promise<string> {
    if (!task.agencyId) throw new Error(`Task ${task.id} has no agencyId`);

    const [agency, agencyErr] = await this.agencyService.queryAgencyById(task.agencyId);
    if (agencyErr || !agency) throw new Error(`Agency ${task.agencyId} not found`);

    const steps = [...agency.steps].sort((a, b) => a.order - b.order);
    let currentInput = task.input;

    for (const step of steps) {
      if (!step.agent) continue;
      currentInput = await this.executeStep(task.id, currentInput, step.agent.id);
    }

    return currentInput;
  }

  private async executeStep(taskId: string, input: string, agentId: string): Promise<string> {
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
      }
    } finally {
      // Ensure the underlying stream generator is closed if we throw mid-iteration.
      // Passing the current input as TReturn satisfies the generator contract.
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
}
