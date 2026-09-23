import { Injectable, Optional } from '@nestjs/common';
import { type CapturedConversationContextPlan, ConversationContextHookContract } from '../contracts/conversation-context-hook.contract';

export abstract class ConversationContextPlanExecutorContract {
  abstract execute(input: Parameters<ConversationContextHookContract['capture']>[0]): Promise<CapturedConversationContextPlan>;
}

@Injectable()
export class ConversationContextHookService extends ConversationContextHookContract {
  constructor(@Optional() private readonly executor?: ConversationContextPlanExecutorContract) {
    super();
  }

  async capture(input: Parameters<ConversationContextHookContract['capture']>[0]): Promise<CapturedConversationContextPlan> {
    if (input.signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
    const resolved = this.executor ? await this.executor.execute(input) : { revision: 0, instructions: null, turnContext: null, context: null };
    if (input.signal?.aborted) throw new Error('HOOK_CONTEXT_CANCELLED');
    return Object.freeze({
      ...resolved,
      context: resolved.context ? Object.freeze({ ...resolved.context, sections: Object.freeze([...resolved.context.sections]) }) : null,
    }) as CapturedConversationContextPlan;
  }
}
