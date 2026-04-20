import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskStreamService } from '../services/task-stream.service';

/**
 * Soft-cancels a task. For `pending` tasks this is effectively authoritative —
 * no executor has started yet. For `running` tasks this is cooperative: the
 * flip-flop in the DB is visible to subscribers, but the in-flight
 * `executeStep` loop does NOT receive an AbortSignal today (TODO), so the
 * current step may still finish before the next status poll. A future refactor
 * should thread an AbortController through `ExecuteTaskUseCase.runExecution`.
 */
@Injectable()
export class CancelTaskUseCase {
  constructor(
    private readonly repo: TaskRepository,
    private readonly stream: TaskStreamService,
    @Inject(EventPublisherContract) private readonly eventPublisher: EventPublisherContract,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<TaskEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const task = await this.repo.findById(id);
      if (!task) {
        this.logger.warn(`error=Task ${id} not found`);
        return null;
      }

      if (task.status !== 'pending' && task.status !== 'running') {
        this.logger.warn(`error=Task ${id} cannot be cancelled from status ${task.status}`);
        return task;
      }

      await this.repo.updateExecutionState(task.id, 'cancelled', task.output ?? 'Cancelada pelo usuário');
      const refreshed = await this.repo.findById(task.id);
      if (refreshed) {
        this.stream.publish(refreshed);
        this.eventPublisher.publish('task.updated', refreshed);
      }
      this.logger.info(`completed`);
      return refreshed;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
