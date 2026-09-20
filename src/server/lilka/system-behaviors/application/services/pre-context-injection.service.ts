import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { mergeHookContexts } from '@/server/shared/helpers/hook-command-output.helper';
import { isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import { type LifecycleHookPayload, PRE_CONTEXT_HOOK_BEHAVIOR_KEYS } from '@/server/shared/types/lifecycle-hook';
import { BehaviorHookService } from './behavior-hook.service';
import { LifecycleHookExecutorService } from './lifecycle-hook-executor.service';
import { lifecycleHookMatches } from './lifecycle-hook-matcher';

@Injectable()
export class PreContextInjectionService {
  constructor(
    @InjectPinoLogger(PreContextInjectionService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly behaviorHooks?: BehaviorHookService,
    @Optional() private readonly executor?: LifecycleHookExecutorService,
  ) {}

  async collectUserPromptContext(payload: LifecycleHookPayload): Promise<string | null> {
    if (isSystem2Forbidden() || payload.hookEvent !== 'UserPromptSubmit' || !this.behaviorHooks || !this.executor) return null;
    const chunks: string[] = [];
    for (const behaviorKey of PRE_CONTEXT_HOOK_BEHAVIOR_KEYS) {
      const bindings = await this.behaviorHooks.findEnabled(payload.projectId, behaviorKey, 'UserPromptSubmit');
      for (const binding of bindings) {
        if (!lifecycleHookMatches(binding, payload)) continue;
        for (const handler of binding.handlers) {
          if (handler.type === 'behavior' || handler.type === 'agency') continue;
          if (handler.async) continue;
          try {
            const chunk = await this.executor.collectAdditionalContext(binding, handler, payload);
            if (chunk) chunks.push(chunk);
          } catch (error) {
            this.logger.warn(
              {
                bindingId: binding.id,
                behaviorKey,
                error: error instanceof Error ? error.message : String(error),
              },
              'Pre-context hook handler failed',
            );
          }
        }
      }
    }
    const merged = mergeHookContexts(chunks);
    if (merged) {
      this.logger.info(
        {
          projectId: payload.projectId,
          conversationId: payload.conversationId,
          messageId: payload.messageId,
          bytes: merged.length,
        },
        'Merged pre-context hook injection',
      );
    }
    return merged || null;
  }
}
