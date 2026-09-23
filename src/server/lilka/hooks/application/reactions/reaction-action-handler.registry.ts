import { Injectable } from '@nestjs/common';
import type { HookActionEntity } from '../../domain/entities/hook-action.entity';

export type ReactionActionHandler = (action: HookActionEntity) => Promise<void>;

@Injectable()
export class ReactionActionHandlerRegistry {
  private readonly handlers = new Map<HookActionEntity['kind'], ReactionActionHandler>();
  register(kind: HookActionEntity['kind'], handler: ReactionActionHandler) {
    this.handlers.set(kind, handler);
  }
  async execute(action: HookActionEntity) {
    const handler = this.handlers.get(action.kind);
    if (!handler) throw new Error(`HOOK_REACTION_HANDLER_UNAVAILABLE:${action.kind}`);
    await handler(action);
  }
}
