import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import type { ReactionDispatch } from './hook-reaction-dispatcher';
import { ReactionExecutor } from './hook-reaction-dispatcher';
import { ReactionActionHandlerRegistry } from './reaction-action-handler.registry';

@Injectable()
export class TypeOrmReactionExecutor extends ReactionExecutor {
  constructor(
    @InjectRepository(HookActionEntity) private readonly actions: Repository<HookActionEntity>,
    private readonly handlers: ReactionActionHandlerRegistry,
  ) {
    super();
  }
  async execute(dispatch: ReactionDispatch) {
    const action = await this.actions.findOneBy({ id: dispatch.actionId });
    if (!action || !action.enabled) throw new Error('HOOK_REACTION_ACTION_UNAVAILABLE');
    await this.handlers.execute(action);
  }
}
