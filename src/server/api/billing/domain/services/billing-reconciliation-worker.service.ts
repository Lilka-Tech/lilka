import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { StripeEventService } from './stripe-event.service';
import { UsageMeterExportService } from './usage-meter-export.service';

@Injectable()
export class BillingReconciliationWorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BillingReconciliationWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly events: StripeEventService,
    private readonly usageMeter: UsageMeterExportService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.CLOUD_BACKGROUND_JOBS_ENABLED === 'false') return;
    this.timer = setInterval(() => void this.run(), Number(process.env.STRIPE_RECONCILIATION_INTERVAL_MS ?? 60_000));
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    // Never overlap two reconciliations over the same provider events.
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.events.reconcile();
      if (result.processed || result.deadLettered) this.logger.log(result);
      const meter = await this.usageMeter.exportPending();
      if (meter.exported) this.logger.log(meter);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    } finally {
      this.running = false;
    }
  }
}
