import type { DataSource, DeepPartial, QueryDeepPartialEntity } from 'typeorm';
import { runSerializedRepositoryWrite, runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { HookActionGraphSchema } from '@/server/shared/hooks';
import { HookActionEntity } from './entities/hook-action.entity';
import { HookDefinitionEntity } from './entities/hook-definition.entity';
import { HookReactionDispatchEntity } from './entities/hook-reaction-dispatch.entity';
import { isLilkagentDefaultMigrationSource, recordLilkagentDefaultDismissal } from './services/lilkagent-hook-default-dismissal';

export class HookRevisionConflictError extends Error {
  constructor() {
    super('HOOK_REVISION_CONFLICT');
  }
}

export class HookConfigurationRepository {
  constructor(private readonly dataSource: DataSource) {}

  createDefinition(input: DeepPartial<HookDefinitionEntity>, actions: Array<DeepPartial<HookActionEntity>> = []) {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const parsed = HookActionGraphSchema.safeParse(
        actions.map((action) => ({
          action: action.config,
          failurePolicy: action.failurePolicy,
        })),
      );
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'HOOK_ACTION_INVALID');
      const definition = await manager.getRepository(HookDefinitionEntity).save(manager.getRepository(HookDefinitionEntity).create(input));
      definition.actions = await manager
        .getRepository(HookActionEntity)
        .save(actions.map((action) => manager.getRepository(HookActionEntity).create({ ...action, hookDefinitionId: definition.id })));
      return definition;
    });
  }

  async updateDefinition(id: string, expectedRevision: number, patch: Partial<Pick<HookDefinitionEntity, 'enabled' | 'order' | 'condition'>>) {
    const update = {
      ...patch,
      revision: () => 'revision + 1',
    } as QueryDeepPartialEntity<HookDefinitionEntity>;
    const result = await runSerializedRepositoryWrite(this.dataSource.getRepository(HookDefinitionEntity), () =>
      this.dataSource
        .getRepository(HookDefinitionEntity)
        .createQueryBuilder()
        .update()
        .set(update)
        .where('id = :id AND revision = :expectedRevision', {
          id,
          expectedRevision,
        })
        .execute(),
    );
    if (result.affected !== 1) throw new HookRevisionConflictError();
    return this.dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ id });
  }

  listForOwner(ownerType: HookDefinitionEntity['ownerType'], ownerId: string) {
    return this.dataSource
      .getRepository(HookDefinitionEntity)
      .find({
        where: { ownerType, ownerId },
        relations: { actions: true },
        order: {
          order: 'ASC',
          id: 'ASC',
          actions: { order: 'ASC', id: 'ASC' },
        },
      })
      .then((definitions) => definitions.map(canonicalDefinition));
  }

  findDefinition(id: string) {
    return this.dataSource
      .getRepository(HookDefinitionEntity)
      .findOne({ where: { id }, relations: { actions: true } })
      .then((definition) => (definition ? canonicalDefinition(definition) : null));
  }

  replaceDefinition(
    id: string,
    expectedRevision: number,
    patch: Partial<Pick<HookDefinitionEntity, 'enabled' | 'order' | 'condition' | 'decisionPrelude' | 'event' | 'resolution'>>,
    actions: Array<DeepPartial<HookActionEntity>>,
  ) {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const parsed = HookActionGraphSchema.safeParse(
        actions.map((action) => ({
          action: action.config,
          failurePolicy: action.failurePolicy,
        })),
      );
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'HOOK_ACTION_INVALID');
      const result = await manager
        .getRepository(HookDefinitionEntity)
        .createQueryBuilder()
        .update()
        .set({
          ...patch,
          revision: () => 'revision + 1',
        } as QueryDeepPartialEntity<HookDefinitionEntity>)
        .where('id = :id AND revision = :expectedRevision', {
          id,
          expectedRevision,
        })
        .execute();
      if (result.affected !== 1) throw new HookRevisionConflictError();
      await manager.getRepository(HookActionEntity).delete({ hookDefinitionId: id });
      await manager
        .getRepository(HookActionEntity)
        .save(actions.map((action) => manager.getRepository(HookActionEntity).create({ ...action, hookDefinitionId: id })));
      return manager.getRepository(HookDefinitionEntity).findOneOrFail({ where: { id }, relations: { actions: true } });
    });
  }

  async deleteDefinition(id: string, expectedRevision: number) {
    const existing = await this.dataSource.getRepository(HookDefinitionEntity).findOne({
      where: { id, revision: expectedRevision },
    });
    const result = await runSerializedRepositoryWrite(this.dataSource.getRepository(HookDefinitionEntity), () =>
      this.dataSource.getRepository(HookDefinitionEntity).delete({ id, revision: expectedRevision }),
    );
    if (result.affected !== 1) throw new HookRevisionConflictError();
    if (existing && isLilkagentDefaultMigrationSource(existing.migrationSource)) {
      await recordLilkagentDefaultDismissal(this.dataSource, existing.migrationSource, existing.ownerId);
    }
  }

  async deleteOwner(ownerType: HookDefinitionEntity['ownerType'], ownerId: string) {
    await runSerializedRepositoryWrite(this.dataSource.getRepository(HookDefinitionEntity), () =>
      this.dataSource.getRepository(HookDefinitionEntity).delete({ ownerType, ownerId }),
    );
  }

  enqueueReaction(input: Pick<HookReactionDispatchEntity, 'hookExecutionId' | 'actionId'>) {
    return runSerializedRepositoryWrite(this.dataSource.getRepository(HookReactionDispatchEntity), () =>
      this.dataSource.getRepository(HookReactionDispatchEntity).save(this.dataSource.getRepository(HookReactionDispatchEntity).create(input)),
    );
  }

  async claimReaction(id: string, workerId: string, now = new Date()) {
    const result = await runSerializedRepositoryWrite(this.dataSource.getRepository(HookReactionDispatchEntity), () =>
      this.dataSource
        .getRepository(HookReactionDispatchEntity)
        .createQueryBuilder()
        .update()
        .set({
          status: 'running',
          claimedBy: workerId,
          claimedAt: now,
          attempt: () => 'attempt + 1',
        })
        .where('id = :id AND status = :status', { id, status: 'pending' })
        .execute(),
    );
    return result.affected === 1 ? this.dataSource.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id }) : null;
  }
}

/** Entity metadata controls execution; expose that same metadata inside the editable config. */
function canonicalDefinition(definition: HookDefinitionEntity): HookDefinitionEntity {
  for (const action of definition.actions ?? []) {
    action.config = {
      ...action.config,
      id: action.id,
      kind: action.kind,
      enabled: action.enabled,
      order: action.order,
      condition: action.condition ?? null,
    } as typeof action.config;
  }
  return definition;
}
