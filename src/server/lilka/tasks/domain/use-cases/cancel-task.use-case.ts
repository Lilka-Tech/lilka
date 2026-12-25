import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskLifecycleNotifierContract } from '../contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskLiveEventService } from '../services/task-live-event.service';
import { TaskTerminalService } from '../services/task-terminal.service';

/**
 * Soft-cancels a task. For `pending` tasks this is effectively authoritative —
 * no executor has started yet. For `running` tasks this is cooperative: the
 * status change is visible to subscribers and the in-flight executor receives
 * an AbortSignal, so well-behaved providers stop without waiting for the next
 * step boundary.
 */
@Injectable()
export class CancelTaskUseCase {
  constructor(
    private readonly repo: TaskRepository,
    private readonly liveEvents: TaskLiveEventService,
    private readonly abortRegistry: TaskAbortRegistryService,
    private readonly taskLifecycleNotifier: TaskLifecycleNotifierContract,
    @InjectPinoLogger(CancelTaskUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly terminal?: TaskTerminalService,
  ) {}

  async execute(id: string, context?: { actorType: 'system'; summary: string; reason: string }): Promise<TaskEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const task = await this.repo.findById(id);
      if (!task) {
        this.logger.warn(`error=Task ${id} not found`);
        return null;
      }

      if (task.status !== TaskStatus.PENDING && task.status !== TaskStatus.RUNNING && task.status !== TaskStatus.WAITING_HUMAN) {
        this.logger.warn(`error=Task ${id} cannot be cancelled from status ${task.status}`);
        return task;
      }

      let terminal: { task: TaskEntity | null };
      if (this.terminal) {
        terminal = await this.terminal.finalize({
          taskId: task.id,
          status: TaskStatus.CANCELLED,
          summary: context?.summary ?? task.output ?? 'Cancelada pelo usuário',
          actorType: context?.actorType ?? 'user',
          reason: context?.reason,
        });
      } else {
        await this.repo.updateExecutionState(task.id, TaskStatus.CANCELLED, context?.summary ?? task.output ?? 'Cancelada pelo usuário');
        terminal = { task: await this.repo.findById(task.id) };
      }
      this.abortRegistry.abort(task.id);
      const refreshed = terminal.task ?? (await this.repo.findById(task.id));
      if (refreshed) {
        if (!this.terminal) {
          this.liveEvents.publishTask(refreshed);
          this.liveEvents.publish(task.id, {
            source: 'task',
            kind: 'task.cancelled',
            type: 'done',
            taskId: task.id,
            status: TaskStatus.CANCELLED,
          });
        }
        this.taskLifecycleNotifier.notifyUpdated(refreshed);
      }

      // Cascade cancel child tasks that depend on this task
      const [dependentChildren, spawnedChildren] = await Promise.all([
        this.repo.findByDependsOnTaskId(id, [TaskStatus.PENDING, TaskStatus.RUNNING, TaskStatus.WAITING_HUMAN]),
        this.repo.findBySpawnedByTaskId(id),
      ]);
      const children = [...new Map([...dependentChildren, ...spawnedChildren].map((child) => [child.id, child])).values()].filter(
        (child) => child.status === TaskStatus.PENDING || child.status === TaskStatus.RUNNING || child.status === TaskStatus.WAITING_HUMAN,
      );
      for (const child of children) {
        await this.execute(child.id, context);
      }

      this.logger.debug(`completed`);
      return refreshed;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
