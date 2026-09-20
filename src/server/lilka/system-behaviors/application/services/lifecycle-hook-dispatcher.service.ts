import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import { type BehaviorHookKey, HOOKABLE_BEHAVIOR_KEYS, type LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import type { SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { BehaviorHookService } from './behavior-hook.service';
import { LifecycleHookCoalescer } from './lifecycle-hook-coalescer.service';
import { LifecycleHookExecutorService } from './lifecycle-hook-executor.service';
import { lifecycleHookMatches } from './lifecycle-hook-matcher';
import { SystemBehaviorService } from './system-behavior.service';

@Injectable()
export class LifecycleHookDispatcher {
  constructor(
    @InjectPinoLogger(LifecycleHookDispatcher.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly behaviorHooks?: BehaviorHookService,
    @Optional() private readonly behaviors?: SystemBehaviorService,
    @Optional() private readonly executor?: LifecycleHookExecutorService,
    @Optional() private readonly coalescer?: LifecycleHookCoalescer,
  ) {}

  dispatch(payload: LifecycleHookPayload): void {
    void this.dispatchAndWait(payload).catch((error) => {
      this.logger.warn({ hookEvent: payload.hookEvent, error: error instanceof Error ? error.message : String(error) }, 'Lifecycle hook dispatch failed');
    });
  }

  async dispatchAndWait(payload: LifecycleHookPayload): Promise<void> {
    if (isSystem2Forbidden() || !this.behaviorHooks || !this.behaviors || !this.executor) return;
    if (payload.hookEvent === 'ComputerHistoryBatch') return;
    const behaviorKeys = payload.behaviorKeys ?? HOOKABLE_BEHAVIOR_KEYS;
    await this.dispatchAsync(payload, behaviorKeys);
  }

  private async dispatchAsync(payload: LifecycleHookPayload, behaviorKeys: BehaviorHookKey[]): Promise<void> {
    for (const behaviorKey of behaviorKeys) {
      if (!HOOKABLE_BEHAVIOR_KEYS.includes(behaviorKey)) continue;
      const behavior = await this.behaviors!.resolve(behaviorKey as SystemBehaviorKey, payload.projectId);
      if (!behavior.enabled) continue;
      const bindings = await this.behaviorHooks!.findEnabled(payload.projectId, behaviorKey, payload.hookEvent);
      for (const binding of bindings) {
        if (!lifecycleHookMatches(binding, payload)) continue;
        for (const handler of binding.handlers) {
          const run = () => this.executor!.execute(binding, handler, payload);
          if (this.coalescer?.shouldCoalesce(payload.hookEvent)) {
            this.coalescer.schedule(binding.id, behaviorKey, payload, () => {
              void run().catch((error) => {
                this.logger.warn({ bindingId: binding.id, error: error instanceof Error ? error.message : String(error) }, 'Coalesced hook failed');
              });
            });
          } else {
            await run();
          }
        }
      }
    }
  }
}
