import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { CloudDataLifecycleService } from './cloud-data-lifecycle.service';
import { CloudOperationsService } from './cloud-operations.service';

@Injectable()
export class CloudMaintenanceWorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CloudMaintenanceWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly dataSource: DataSource,
    private readonly operations: CloudOperationsService,
    private readonly lifecycle: CloudDataLifecycleService,
    @Optional() private readonly secrets?: SecretVaultJournalService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.CLOUD_BACKGROUND_JOBS_ENABLED === 'false') return;
    if (this.dataSource.options.type !== 'postgres') return;
    const interval = Number(process.env.CLOUD_MAINTENANCE_INTERVAL_MS ?? 60_000);
    this.timer = setInterval(() => void this.run(), interval);
    this.timer.unref?.();
    void this.run();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    // Secret reconciliation has its own failure boundary: another maintenance
    // subsystem being unavailable must not starve durable retirement work.
    try {
      const secrets = await this.secrets?.reconcile();
      if (secrets?.failed) this.logger.warn({ cloudSecretReconciliation: secrets });
    } catch {
      this.logger.error('Secret vault reconciliation is unavailable');
    }
    try {
      const result = await this.operations.runMaintenance();
      await this.lifecycle.processDueDeletion();
      if (Object.values(result).some(Boolean)) this.logger.log(result);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    }
  }
}
