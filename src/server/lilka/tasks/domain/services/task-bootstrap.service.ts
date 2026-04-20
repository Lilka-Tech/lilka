import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from '../use-cases/execute-task.use-case';

/**
 * Re-dispatches orphaned tasks when the Nest application boots.
 *
 * Motivation: tasks are scheduled in-process via `ExecuteTaskUseCase` — if the
 * server crashes or restarts while a task sits in `pending` (or transitions to
 * `running` but never completes), nothing picks it up afterwards. Every boot
 * we:
 *   - Re-queue all `pending` tasks whose dependency (if any) has already
 *     completed.
 *   - Mark `running` tasks as `failed` (no in-process state survived the
 *     restart) so the UI can offer Retry.
 */
@Injectable()
export class TaskBootstrapService implements OnApplicationBootstrap {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.logger.info(`rescuing orphaned tasks`);

    // 1. Running → failed (state didn't survive the restart).
    const running = await this.repo.findByStatus('running');
    for (const task of running) {
      try {
        await this.repo.updateExecutionState(task.id, 'failed', task.output ?? 'Server reiniciou durante execução');
        this.logger.warn(`rescued running task ${task.id} → failed`);
      } catch (err) {
        this.logger.error(`failed to mark running task ${task.id} as failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // 2. Pending → dispatch if no dependency blocks it.
    const pending = await this.repo.findByStatus('pending');
    for (const task of pending) {
      if (task.dependsOnTaskId) {
        const dep = await this.repo.findById(task.dependsOnTaskId);
        if (!dep || dep.status !== 'completed') continue;
      }
      this.logger.info(`re-dispatching orphaned pending task ${task.id}`);
      this.executeTaskUseCase.execute(task.id).catch((err) => {
        const stack = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`rescue execution error for task ${task.id}: ${stack}`, err);
      });
    }

    this.logger.info(`rescue completed (running=${running.length}, pending=${pending.length})`);
  }
}
