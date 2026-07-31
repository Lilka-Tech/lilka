import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from '../use-cases/execute-task.use-case';

/**
 * Re-dispatches ready pending tasks when the Nest application boots.
 *
 * Motivation: tasks are scheduled in-process via `ExecuteTaskUseCase` — if the
 * server crashes or restarts while a task sits in `pending`, nothing picks it
 * up afterwards. Running tasks are intentionally left to the lease recovery
 * service, which waits for their persisted heartbeat to expire before an
 * atomic reclaim. That prevents a new process from double-running fresh work.
 */
@Injectable()
export class TaskBootstrapService implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(TaskBootstrapService.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.logger.info(`rescuing orphaned tasks`);

    const pending = await this.repo.findByStatus(TaskStatus.PENDING);
    for (const task of pending) {
      if (task.dependsOnTaskId) {
        const dep = await this.repo.findById(task.dependsOnTaskId);
        const ready = task.targetStepId ? dep?.completedStepIds?.includes(task.targetStepId) : dep?.status === TaskStatus.COMPLETED;
        if (!ready) continue;
      }
      this.logger.info(`re-dispatching orphaned pending task ${task.id}`);
      this.executeTaskUseCase.execute(task.id).catch((err) => {
        const stack = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`rescue execution error for task ${task.id}: ${stack}`, err);
      });
    }

    this.logger.info(`rescue completed (pending=${pending.length})`);
  }
}
