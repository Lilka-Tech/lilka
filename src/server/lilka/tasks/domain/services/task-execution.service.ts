import { Inject, Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import type { AppStreamToolApprovalRequest, QualityGateResultEvent, SubagentStreamEvent } from '@/server/lilka/messages/domain/types/stream-events';
import { AgencyContract } from '../contracts/agency.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskProgressMapperContract } from '../contracts/task-progress-mapper.contract';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { type TaskProgressChunk, TaskStreamService } from './task-stream.service';

@Injectable()
export class TaskExecutionService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    @Inject(MessageContract) private readonly messageService: MessageContract,
    @Inject(AgencyContract) private readonly agencyService: AgencyContract,
    @Inject(EventPublisherContract) private readonly eventPublisher: EventPublisherContract,
    private readonly stream: TaskStreamService,
    @Inject(TaskProgressMapperContract) private readonly taskProgressChunkMapper: TaskProgressMapperContract,
  ) {}

  async execute(taskId: string) {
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

  async updateStatus(task: TaskEntity, status: TaskEntity['status'], output?: string | null) {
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

  executeSafely(taskId: string) {
    this.logger.info(`input=taskId="${taskId}"`);
    this.execute(taskId).catch((err) => {
      const stack = err instanceof Error ? err.stack || err.message : String(err);
      this.logger.error(`Execution error for task ${taskId}: ${stack}`, err);
    });
    this.logger.info(`completed`);
  }

  runIndependent(tasks: TaskEntity[]) {
    this.logger.info(`input=tasks.length=${tasks.length}`);
    tasks
      .filter((t) => !t.dependsOnTaskId)
      .forEach((t) => {
        this.executeSafely(t.id);
      });
    this.logger.info(`completed`);
  }

  async retryTask(taskId: string) {
    this.logger.info(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'failed') {
      this.logger.info(`completed`);
      return null;
    }

    await this.repo.resetForRetry(task.id);
    const saved = await this.repo.findById(task.id);

    if (!saved) {
      this.logger.info(`completed`);
      return null;
    }

    this.stream.publish(saved);
    this.executeSafely(saved.id);

    this.logger.info(`completed`);
    return saved;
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

  private forwardChunk(
    taskId: string,
    chunk: TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest | QualityGateResultEvent | { type: string; [key: string]: unknown },
  ) {
    if (!('type' in chunk)) return;

    const progressChunk: TaskProgressChunk | null = this.taskProgressChunkMapper.mapChunk(taskId, chunk as { type: string; [key: string]: unknown });
    if (progressChunk) {
      this.stream.publishChunk(progressChunk);
    }
  }
}
