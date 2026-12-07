import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CloudRunEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import type { CloudRunState } from '@/server/shared/cloud/cloud-job.contract';
import { CloudTaskEntity } from '../entities/cloud-task.entity';
import { CloudTaskService } from './cloud-task.service';

/**
 * Polls cloud_run status and projects it into cloud_task for cross-process updates (runner → API subscription).
 */
@Injectable()
export class CloudTaskRunSyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CloudTaskRunSyncService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    @InjectRepository(CloudTaskEntity) private readonly tasks: Repository<CloudTaskEntity>,
    @InjectRepository(CloudRunEntity) private readonly runs: Repository<CloudRunEntity>,
    private readonly cloudTasks: CloudTaskService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.CLOUD_BACKGROUND_JOBS_ENABLED === 'false') return;
    const interval = Number(process.env.CLOUD_TASK_SYNC_MS ?? 3_000);
    this.timer = setInterval(() => void this.sync(), interval);
    this.timer.unref?.();
    void this.sync();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async sync(): Promise<void> {
    try {
      const openTasks = await this.tasks
        .createQueryBuilder('task')
        .where('task.status IN (:...statuses)', { statuses: ['pending', 'running'] })
        .orderBy('task.updatedAt', 'ASC')
        .take(50)
        .getMany();
      for (const task of openTasks) {
        const run = await this.runs.findOneBy({ id: task.cloudRunId });
        if (!run) continue;
        await this.cloudTasks.syncFromRunStatus(run.id, run.status as CloudRunState, run.outcome ?? null);
      }
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    }
  }
}
