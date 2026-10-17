import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ReactionPublisher } from './hook-reaction-dispatcher';
import { HookReactionWorker } from './hook-reaction-worker';

@Injectable()
export class WorkerReactionPublisher extends ReactionPublisher implements OnModuleDestroy {
  private readonly logger = new Logger(WorkerReactionPublisher.name);
  private readonly pending = new Map<string, Promise<void>>();
  private stopped = false;
  constructor(private readonly modules: ModuleRef) {
    super();
  }
  publish(id: string): Promise<void> {
    if (this.stopped) return Promise.reject(new Error('HOOK_REACTION_PUBLISHER_STOPPED'));
    if (this.pending.has(id)) return Promise.resolve();
    const task = new Promise<void>((resolve) => setImmediate(resolve))
      .then(async () => {
        if (!this.stopped) await this.modules.get(HookReactionWorker, { strict: false }).handle(id);
      })
      .catch((error) => {
        this.logger.error(`Hook reaction worker failed for ${id}`, error);
      })
      .finally(() => {
        this.pending.delete(id);
      });
    this.pending.set(id, task);
    return Promise.resolve();
  }
  async onModuleDestroy() {
    this.stopped = true;
    await Promise.all(this.pending.values());
  }
}
