import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { TextStreamPart, ToolSet } from 'ai';
import { AgencyExecutionBridge } from '@/server/modules/bridge/domain/services/agency-execution.bridge';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { AppExecutionStreamChunk, QualityGateResultEvent } from '@/shared/stream-events';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { mapChunkToTaskProgress } from './task-progress-chunk.mapper';
import { type TaskProgressChunk, TaskStreamService } from './task-stream.service';

@Injectable()
export class TaskExecutionService {
  private readonly logger = new Logger(TaskExecutionService.name);

  constructor(
    private readonly repo: TaskRepository,
    private readonly agencyExecutionBridge: AgencyExecutionBridge,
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
        agencyId: task.agency.id,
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
    const stream = this.agencyExecutionBridge.executeAgency({
      agencyId: task.agency.id,
      input: task.input,
      taskId: task.id,
    });

    const iterator = stream[Symbol.asyncIterator]();
    let currentStepId: string | undefined;

    while (true) {
      const { value, done } = await iterator.next();
      if (done) return value;

      if ('type' in value && value.type === 'step-context') {
        currentStepId = (value as { stepId: string }).stepId;
        continue;
      }

      this.forwardChunk(task.id, value, currentStepId);
    }
  }

  private forwardChunk(
    taskId: string,
    chunk: TextStreamPart<ToolSet> | SubagentStreamEvent | QualityGateResultEvent,
    currentStepId?: string,
  ) {
    if (!('type' in chunk)) return;

    const progressChunk: TaskProgressChunk | null = mapChunkToTaskProgress(
      taskId,
      chunk as AppExecutionStreamChunk,
    );
    if (progressChunk) {
      if (currentStepId && !progressChunk.stepId) {
        progressChunk.stepId = currentStepId;
      }
      this.stream.publishChunk(progressChunk);
    }
  }
}
