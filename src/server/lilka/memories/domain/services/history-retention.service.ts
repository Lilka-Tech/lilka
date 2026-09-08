import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { CurationBatchService } from './curation-batch.service';
import { HistoryService } from './history.service';

/** Storage maintenance must not depend on enabled capture or successful models. */
@Injectable()
export class HistoryRetentionService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HistoryRetentionService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<void> | null = null;
  private stopping = false;

  constructor(
    private readonly history: HistoryService,
    private readonly batches: CurationBatchService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.sweep();
    }, 60_000);
    this.timer.unref();
  }

  async sweep(): Promise<void> {
    if (this.stopping || this.running) return;
    const work = Promise.all([
      this.history.expireAll().catch(() => {
        // Never log paths, evidence, account IDs or captured content.
        this.logger.warn('History retention failed; maintenance will retry');
      }),
      this.batches.recoverExpired().catch(() => {
        this.logger.warn('Curation lease recovery failed; maintenance will retry');
      }),
    ]).then(() => {});
    this.running = work;
    try {
      await work;
    } finally {
      this.running = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
