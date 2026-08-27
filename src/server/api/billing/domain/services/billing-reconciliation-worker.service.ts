import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { StripeEventService } from './stripe-event.service';

@Injectable()
export class BillingReconciliationWorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BillingReconciliationWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly events: StripeEventService) {}

  onApplicationBootstrap(): void {
    if (process.env.CLOUD_BACKGROUND_JOBS_ENABLED === 'false') return;
    this.timer = setInterval(() => void this.run(), Number(process.env.STRIPE_RECONCILIATION_INTERVAL_MS ?? 60_000));
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    try {
      const result = await this.events.reconcile();
      if (result.processed || result.deadLettered) this.logger.log(result);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    }
  }
}
