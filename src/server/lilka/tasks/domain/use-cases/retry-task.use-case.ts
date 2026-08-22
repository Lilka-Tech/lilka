import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskLiveEventService } from '../services/task-live-event.service';
import { ExecuteTaskUseCase } from './execute-task.use-case';

@Injectable()
export class RetryTaskUseCase {
  constructor(
    private readonly repo: TaskRepository,
    private readonly liveEvents: TaskLiveEventService,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    @InjectPinoLogger(RetryTaskUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<TaskEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const task = await this.repo.findById(id);
      if (!task || (task.status !== 'failed' && task.status !== 'cancelled')) {
        this.logger.warn(`error=Task ${id} cannot be retried (not found or not in failed/cancelled state)`);
        this.logger.debug(`completed`);
        return null;
      }

      await this.repo.resetForRetry(task.id);
      const saved = await this.repo.findById(task.id);

      if (!saved) {
        this.logger.debug(`completed`);
        return null;
      }

      this.liveEvents.publishTask(saved);
      this.executeTaskUseCase.execute(saved.id).catch((err) => {
        const stack = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Execution error for task ${saved.id}: ${stack}`, err);
      });

      this.logger.debug(`completed`);
      return saved;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
