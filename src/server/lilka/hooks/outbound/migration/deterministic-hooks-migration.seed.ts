import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { HookCondition } from '@/server/shared/hooks';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '../../domain/entities/hook-migration-diagnostic.entity';

const MIGRATION_ID = '20261017-deterministic-hooks';

export function hasDecisionCondition(condition: HookCondition | null): boolean {
  if (!condition) return false;
  if (condition.op === 'all' || condition.op === 'any') return condition.conditions.some(hasDecisionCondition);
  if (condition.op === 'not') return hasDecisionCondition(condition.condition);
  return 'path' in condition && condition.path.startsWith('decision.');
}

/** Remove only obsolete probabilistic predicates from native defaults. */
export function withoutDecisionConditions(condition: HookCondition | null): HookCondition | null {
  if (!condition) return null;
  if (condition.op === 'all' || condition.op === 'any') {
    const conditions = condition.conditions.map(withoutDecisionConditions).filter((item): item is HookCondition => item !== null);
    return conditions.length === 0 ? null : conditions.length === 1 ? conditions[0] : { ...condition, conditions };
  }
  if (condition.op === 'not') {
    const child = withoutDecisionConditions(condition.condition);
    return child ? { ...condition, condition: child } : null;
  }
  return 'path' in condition && condition.path.startsWith('decision.') ? null : condition;
}

@Injectable()
export class DeterministicHooksMigrationSeed {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async runBootstrap(): Promise<void> {
    await this.db.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
    if ((await this.db.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])).length) return;
    if (!(await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='hook_definition_entity'")).length) return;
    await runSerializedTransaction(this.db, async (manager) => {
      const definitions = await manager.getRepository(HookDefinitionEntity).find({ relations: ['actions'] });
      for (const definition of definitions) {
        const native = definition.migrationSource?.kind.startsWith('lilkagent-') ?? false;
        const gated =
          hasDecisionCondition(definition.condition) ||
          definition.actions.some((action) => hasDecisionCondition(action.condition) || hasDecisionCondition(action.config.condition));
        if (!definition.decisionPrelude && !gated) continue;
        const patch: Partial<HookDefinitionEntity> = { decisionPrelude: null, revision: definition.revision + 1 };
        if (native) {
          patch.condition = withoutDecisionConditions(definition.condition);
          for (const action of definition.actions) {
            if (!hasDecisionCondition(action.condition) && !hasDecisionCondition(action.config.condition)) continue;
            const condition = withoutDecisionConditions(action.condition);
            await manager.getRepository(HookActionEntity).update(action.id, {
              condition,
              config: { ...action.config, condition: withoutDecisionConditions(action.config.condition) },
              revision: action.revision + 1,
            } as never);
          }
        } else if (gated) {
          // A custom probabilistic condition cannot be silently turned into an unconditional action.
          patch.enabled = false;
          await manager.getRepository(HookMigrationDiagnosticEntity).upsert(
            {
              sourceKind: 'deterministic-hooks',
              sourceId: definition.id,
              ownerId: definition.ownerId,
              code: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED',
            },
            ['sourceKind', 'sourceId'],
          );
        }
        await manager.getRepository(HookDefinitionEntity).update(definition.id, patch as never);
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'deterministic-hooks' }),
      ]);
    });
  }
}
