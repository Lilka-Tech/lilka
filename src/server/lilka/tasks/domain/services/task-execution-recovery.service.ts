import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { ExecuteTaskUseCase } from '../use-cases/execute-task.use-case';
import { shouldPreserveTaskProgress } from './task-execution-checkpoint.service';
import { TASK_EXECUTION_HEARTBEAT_INTERVAL_MS, TASK_EXECUTION_LEASE_TIMEOUT_MS, TASK_EXECUTION_RECOVERY_INTERVAL_MS } from './task-execution-lease.constants';
import { TaskLiveEventService } from './task-live-event.service';

/**
 * Reclaims only executions whose persisted lease stopped heartbeating. This is
 * deliberately independent of browser subscriptions and of the in-memory abort
 * registry, so a server restart cannot leave a task permanently `running`.
 */
@Injectable()
export class TaskExecutionRecoveryService implements OnApplicationBootstrap, OnModuleDestroy {
  static readonly HEARTBEAT_INTERVAL_MS = TASK_EXECUTION_HEARTBEAT_INTERVAL_MS;
  static readonly LEASE_TIMEOUT_MS = TASK_EXECUTION_LEASE_TIMEOUT_MS;
  static readonly RECOVERY_INTERVAL_MS = TASK_EXECUTION_RECOVERY_INTERVAL_MS;

  private recoveryTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectPinoLogger(TaskExecutionRecoveryService.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly liveEvents: TaskLiveEventService,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    @Optional() private readonly settings?: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.recoverStaleExecutions();
    this.recoveryTimer = setInterval(() => {
      void this.recoverStaleExecutions().catch((error) => {
        this.logger.error(`periodic execution recovery failed: ${error instanceof Error ? error.stack || error.message : String(error)}`);
      });
    }, TaskExecutionRecoveryService.RECOVERY_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    this.recoveryTimer = null;
  }

  isLeaseStale(task: Pick<TaskEntity, 'executionHeartbeatAt'>, now = new Date()): boolean {
    return !task.executionHeartbeatAt || now.getTime() - task.executionHeartbeatAt.getTime() >= TaskExecutionRecoveryService.LEASE_TIMEOUT_MS;
  }

  async recoverStaleExecutions(): Promise<void> {
    const staleBefore = new Date(Date.now() - TaskExecutionRecoveryService.LEASE_TIMEOUT_MS);
    const staleTasks = await this.repo.findStaleRunningExecutions(staleBefore);
    for (const task of staleTasks) {
      try {
        await this.recoverTask(task, staleBefore);
      } catch (error) {
        this.logger.error(`failed to recover stale task ${task.id}: ${error instanceof Error ? error.stack || error.message : String(error)}`);
      }
    }
  }

  async recoverTask(task: TaskEntity, staleBefore = new Date(Date.now() - TaskExecutionRecoveryService.LEASE_TIMEOUT_MS)): Promise<boolean> {
    if (task.executionHeartbeatAt && task.executionHeartbeatAt > staleBefore) return false;
    if (task.triggerExecution?.curation) {
      // Curation can have durable external writes. Its batch reconciler owns
      // retries; generic task recovery must never replay an uncertain operation.
      const claimed = await this.repo.requeueStaleExecution(task.id, staleBefore);
      if (!claimed) return false;
      await this.repo.update({
        id: task.id,
        status: TaskStatus.FAILED,
        terminalOutcome: { status: 'failed', summary: 'Curadoria interrompida; consulte a reconciliação do lote.', reason: 'interrupted' },
      });
      const interrupted = await this.repo.findById(task.id);
      if (interrupted) this.liveEvents.publishTask(interrupted);
      return true;
    }
    const resumeInterruptedTasks = this.settings ? ((await this.settings.execute()).resumeInterruptedTasks ?? true) : true;
    if (!resumeInterruptedTasks) {
      const claimed = await this.repo.requeueStaleExecution(task.id, staleBefore);
      if (!claimed) return false;
      await this.repo.update({
        id: task.id,
        status: TaskStatus.FAILED,
        output: [task.output, '[Lilka] Task interrompida após perda do executor. A retomada automática está desativada.'].filter(Boolean).join('\n\n'),
        terminalOutcome: { status: 'failed', summary: 'Execução interrompida após perda do executor.', reason: 'interrupted' },
      });
      return true;
    }
    const claimed = await this.repo.requeueStaleExecution(task.id, staleBefore);
    if (!claimed) return false;

    if (shouldPreserveTaskProgress(task)) await this.repo.prepareForResume(task.id);
    else await this.repo.resetForRetry(task.id);

    const resumed = await this.repo.findById(task.id);
    if (resumed) this.liveEvents.publishTask(resumed);
    this.logger.warn(`reclaiming stale task execution taskId=${task.id}`);
    this.executeTaskUseCase.execute(task.id).catch((err) => {
      const stack = err instanceof Error ? err.stack || err.message : String(err);
      this.logger.error(`recovered execution error for task ${task.id}: ${stack}`, err);
    });
    return true;
  }
}
