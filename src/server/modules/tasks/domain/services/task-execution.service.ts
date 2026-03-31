import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { TextStreamPart, ToolSet } from 'ai';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { AppExecutionStreamChunk, QualityGateResultEvent } from '@/server/modules/messages/domain/types/stream-events';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { mapChunkToTaskProgress } from './task-progress-chunk.mapper';
import { type TaskProgressChunk, TaskStreamService } from './task-stream.service';

@Injectable()
export class TaskExecutionService {
  private readonly logger = new Logger(TaskExecutionService.name);

  constructor(
    private readonly repo: TaskRepository,
    private readonly messageService: MessageService,
    private readonly agencyService: AgencyService,
    private readonly eventEmitter: EventEmitter2,
    private readonly stream: TaskStreamService,
  ) {}

  async execute(taskId: string) {
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'pending') return;

    await this.updateStatus(task, 'running');

    try {
      const output = await this.runExecution(task);

      await this.updateStatus(task, 'completed', output);

      this.eventEmitter.emit('task.completed', {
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

      this.eventEmitter.emit('task.failed', {
        taskId: task.id,
        error: String(err),
      });
    }
  }

  async updateStatus(task: TaskEntity, status: TaskEntity['status'], output?: string | null) {
    task.status = status;
    if (output !== undefined) {
      task.output = output;
    }
    await this.repo.updateExecutionState(task.id, status, output);

    const refreshed = await this.repo.findById(task.id);
    if (refreshed) {
      this.eventEmitter.emit('task.updated', refreshed);
      this.stream.publish(refreshed);
    }
  }

  executeSafely(taskId: string) {
    this.execute(taskId).catch((err) => {
      this.logger.error(`Execution error for task ${taskId}`, err);
    });
  }

  runIndependent(tasks: TaskEntity[]) {
    tasks
      .filter((t) => !t.dependsOnTaskId)
      .forEach((t) => {
        this.executeSafely(t.id);
      });
  }

  async retryTask(taskId: string) {
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'failed') return null;

    await this.repo.resetForRetry(task.id);
    const saved = await this.repo.findById(task.id);

    if (!saved) return null;

    this.stream.publish(saved);
    this.executeSafely(saved.id);

    return saved;
  }

  private async runExecution(task: TaskEntity): Promise<string> {
    if (!task.agencyId) throw new Error(`Task ${task.id} has no agencyId`);

    const agency = await this.agencyService.queryAgencyById(task.agencyId);
    if (!agency) throw new Error(`Agency ${task.agencyId} not found`);

    const steps = [...agency.steps].sort((a, b) => a.order - b.order);
    let currentInput = task.input;

    for (const step of steps) {
      if (!step.agent) continue;

      const stream = this.messageService.generateStream({
        taskId: task.id,
        userPrompt: currentInput,
        agentId: step.agent.id,
      });

      const iterator = stream[Symbol.asyncIterator]();
      while (true) {
        const { value, done } = await iterator.next();
        if (done) {
          currentInput = value;
          break;
        }
        this.forwardChunk(task.id, value);
      }
    }

    return currentInput;
  }

  private async forwardChunk(
    taskId: string,
    chunk: TextStreamPart<ToolSet> | SubagentStreamEvent | QualityGateResultEvent,
  ) {
    if (!('type' in chunk)) return;

    const progressChunk: TaskProgressChunk | null = mapChunkToTaskProgress(
      taskId,
      chunk as AppExecutionStreamChunk,
    );

    if (progressChunk?.type === 'usage') {
      const task = await this.repo.findById(taskId);
      if (task) {
        task.promptTokens = (task.promptTokens || 0) + (progressChunk.promptTokens || 0);
        task.completionTokens = (task.completionTokens || 0) + (progressChunk.completionTokens || 0);
        task.totalTokens = (task.totalTokens || 0) + (progressChunk.totalTokens || 0);
        task.totalCost = Number(task.totalCost || 0) + Number(progressChunk.totalCost || 0);
        await this.repo.save(task);
      }
    }

    if (progressChunk) {
      this.stream.publishChunk(progressChunk);
    }
  }
}
