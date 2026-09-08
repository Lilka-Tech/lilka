import { Injectable, type OnApplicationBootstrap, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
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
    @Optional() private readonly settings?: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.logger.info(`rescuing orphaned tasks`);

    const pending = await this.repo.findByStatus(TaskStatus.PENDING);
    const resumeInterruptedTasks = this.settings ? ((await this.settings.execute()).resumeInterruptedTasks ?? true) : true;
    for (const task of pending) {
      if (task.triggerExecution?.curation) {
        await this.repo.update({
          id: task.id,
          status: TaskStatus.FAILED,
          terminalOutcome: { status: 'failed', summary: 'Curadoria interrompida pelo reinício; consulte a reconciliação do lote.', reason: 'interrupted' },
        });
        continue;
      }
      if (task.dependsOnTaskId) {
        const dep = await this.repo.findById(task.dependsOnTaskId);
        const ready = task.targetStepId ? dep?.completedStepIds?.includes(task.targetStepId) : dep?.status === TaskStatus.COMPLETED;
        if (!ready) continue;
      }
      if (!resumeInterruptedTasks) {
        await this.repo.update({
          id: task.id,
          status: TaskStatus.FAILED,
          output: [task.output, '[Lilka] Task interrompida pelo reinício. A retomada automática está desativada.'].filter(Boolean).join('\n\n'),
          terminalOutcome: { status: 'failed', summary: 'Execução interrompida pelo reinício.', reason: 'interrupted' },
        });
        continue;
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
