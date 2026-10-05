import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HookActionConfigSchema } from '@/server/shared/hooks';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import type { ReactionDispatch } from './hook-reaction-dispatcher';
import { ReactionExecutor } from './hook-reaction-dispatcher';
import { ReactionActionHandlerRegistry } from './reaction-action-handler.registry';

@Injectable()
export class TypeOrmReactionExecutor extends ReactionExecutor {
  constructor(
    @InjectRepository(HookActionEntity) private readonly actions: Repository<HookActionEntity>,
    private readonly handlers: ReactionActionHandlerRegistry,
    private readonly curation: HistoryCurationService,
  ) {
    super();
  }
  async execute(dispatch: ReactionDispatch) {
    if (dispatch.actionSnapshot) {
      const target = validatedMemoryTarget(dispatch);
      await this.curation.runGenerationMemory(dispatch.hookExecutionId, target.type, target.id, dispatch.actionSnapshot.engineRunId);
      return;
    }
    const action = await this.actions.findOneBy({ id: dispatch.actionId });
    if (!action || !action.enabled) throw new Error('HOOK_REACTION_ACTION_UNAVAILABLE');
    if (action.config.kind === 'transform' && action.config.transform.id === 'memory-extraction') {
      throw new Error('HOOK_REACTION_SNAPSHOT_MISSING');
    }
    await this.handlers.execute(action);
  }
}

function validatedMemoryTarget(dispatch: ReactionDispatch): { type: 'user' | 'project'; id: string } {
  const snapshot = dispatch.actionSnapshot;
  if (!snapshot) throw new Error('HOOK_REACTION_SNAPSHOT_MISSING');
  const config = HookActionConfigSchema.safeParse(snapshot.config);
  if (!config.success || config.data.kind !== 'transform') throw new Error('HOOK_REACTION_SNAPSHOT_INVALID');
  const identity = [
    snapshot.kind === 'memory-extraction',
    Number.isSafeInteger(snapshot.revision) && snapshot.revision > 0,
    config.data.transform.id === 'memory-extraction',
    config.data.id === dispatch.actionId,
    config.data.config.scope === snapshot.target.type,
    snapshot.target.id === snapshot.scope[snapshot.target.type],
  ];
  if (!identity.every(Boolean)) throw new Error('HOOK_REACTION_SNAPSHOT_INVALID');
  return snapshot.target;
}
