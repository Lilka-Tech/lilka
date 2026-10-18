import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { IdleSkillReviewService } from '../../domain/services/idle-skill-review.service';
import { HookReactionDispatcher } from './hook-reaction-dispatcher';
@Injectable()
export class HookReactionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HookReactionWorker.name);
  private timer?: ReturnType<typeof setTimeout>;
  private maintenance?: Promise<unknown>;
  private idleMaintenance?: Promise<void>;
  private stopped = false;
  constructor(
    private readonly dispatcher: HookReactionDispatcher,
    private readonly idleReviews?: IdleSkillReviewService,
  ) {}
  handle(dispatchId: string) {
    return this.stopped ? Promise.resolve(false) : this.dispatcher.work(dispatchId);
  }
  recover() {
    return this.dispatcher.recover();
  }
  async onModuleInit() {
    try {
      await this.recover();
    } catch (error) {
      this.logger.error('Hook reaction startup recovery failed', error);
    }
    this.schedule();
  }
  private schedule() {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.stopped) return;
      // Only pending/retry are swept. Never reset a live running claim.
      this.maintenance = this.dispatcher
        .maintain(100)
        .then((count) => {
          if (!this.stopped && !this.idleMaintenance && this.idleReviews) {
            this.idleMaintenance = this.idleReviews
              .drain()
              .catch((error) => this.logger.error('Idle skill review failed', error))
              .finally(() => {
                this.idleMaintenance = undefined;
              });
          }
          return count;
        })
        .catch((error) => this.logger.error('Hook reaction maintenance failed', error))
        .finally(() => {
          this.maintenance = undefined;
          this.schedule();
        });
    }, 1_000);
    this.timer.unref?.();
  }
  async onModuleDestroy() {
    this.stopped = true;
    this.idleReviews?.clear();
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await this.maintenance;
    await this.idleMaintenance;
  }
}
