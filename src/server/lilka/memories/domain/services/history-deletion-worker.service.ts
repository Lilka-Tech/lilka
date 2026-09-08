import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { HistoryDeletionService } from './history-deletion.service';
import { HistoryProviderDeletionService } from './history-provider-deletion.service';

/** Only already authorized, persisted deletion requests are resumed. */
@Injectable()
export class HistoryDeletionWorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HistoryDeletionWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<void> | null = null;
  private stopping = false;
  constructor(
    private readonly deletions: HistoryDeletionService,
    private readonly providers: HistoryProviderDeletionService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.sweep();
    }, 60_000);
    this.timer.unref();
  }
  async sweep(): Promise<void> {
    if (this.stopping || this.running) return;
    this.running = this.run();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }
  private async run(): Promise<void> {
    try {
      const ids = await this.deletions.runnable();
      for (const id of ids) {
        if (this.stopping) break;
        try {
          await this.deletions.removeLocalArtifacts(id);
          if (this.stopping) break;
          await this.deletions.advanceExecutionCleanup(id);
          if (this.stopping) break;
          await this.providers.removeRecords(id);
          if (this.stopping) break;
          await this.providers.reconcileRecords(id);
          if (this.stopping) break;
          await this.providers.cleanupOperationalSql(id);
        } catch {
          this.logger.warn('History deletion remains pending; persisted state will be checked again');
        }
      }
    } catch {
      this.logger.warn('History deletion maintenance unavailable; will retry');
    }
  }
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
