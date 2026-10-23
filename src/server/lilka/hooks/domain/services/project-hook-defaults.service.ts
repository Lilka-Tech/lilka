import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { CONTEXT_COMPRESSION_INPUT_PROMPT, CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import { CONVERSATION_TITLE_HOOK_PROMPT, CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import {
  IMPROVEMENT_MANAGER_AGENT_ID,
  LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT,
  LILKAGENT_TOOL_FAILURE_HOOK_PROMPT,
  LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT,
} from '@/server/shared/constants/improvement-manager.constants';
import { LILKAGENT_LEGACY_AGENT_NAMES, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { HookCondition, HookEventName } from '@/server/shared/hooks';
import { HookActionEntity } from '../entities/hook-action.entity';
import { HookDefinitionEntity } from '../entities/hook-definition.entity';
import { LEGACY_IMPROVEMENT_HOOK_DEFAULTS } from './legacy-improvement-hook-defaults';
import {
  LEGACY_LILKAGENT_HOOK_SOURCE_KINDS,
  LILKAGENT_MEMORY_EXTRACTION_CONDITION,
  LILKAGENT_PROJECT_IMPROVEMENT_CONDITION,
  LILKAGENT_TOOL_FAILURE_CONDITION,
  LILKAGENT_USER_IMPROVEMENT_CONDITION,
} from './lilkagent-default-hook-conditions';
import { isLilkagentDefaultDismissed } from './lilkagent-hook-default-dismissal';

type HookOwnerType = 'user' | 'project' | 'agent';

@Injectable()
export class ProjectHookDefaultsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Ensures defaults for the project default chat agent when it already exists. */
  async ensureProjectDefaults(projectId: string): Promise<void> {
    await this.ensureSchema();
    const agentId = await this.resolveLilkagentId(projectId);
    if (!agentId) return;
    await this.ensureForLilkagent(agentId, projectId);
  }

  async ensureForLilkagent(agentId: string, _projectId: string): Promise<void> {
    await this.ensureSchema();
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await this.deprecateSupersededDefaults(manager, agentId);
      const rtkToolId = await this.resolveRtkToolId(manager);
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-memory-extraction-project-v2',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 0,
        event: 'agent_message_after',
        actionKind: 'transform',
        referenceId: 'memory-extraction',
        config: { scope: 'project' },
        condition: LILKAGENT_MEMORY_EXTRACTION_CONDITION,
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-memory-extraction-user-v2',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 5,
        event: 'agent_message_after',
        actionKind: 'transform',
        referenceId: 'memory-extraction',
        config: { scope: 'user' },
        condition: LILKAGENT_MEMORY_EXTRACTION_CONDITION,
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-knowledge-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 10,
        event: 'user_message_before',
        actionKind: 'retrieval',
        referenceId: 'knowledge',
        config: {},
        condition: { op: 'eq', path: 'operation.kind', value: 'assembly' },
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-chronicles-retrieval-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 15,
        event: 'user_message_before',
        actionKind: 'retrieval',
        referenceId: 'project-chronicles',
        config: {},
        condition: { op: 'eq', path: 'operation.kind', value: 'assembly' },
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-instructions-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 20,
        event: 'user_message_before',
        actionKind: 'retrieval',
        referenceId: 'agents-md',
        config: {},
        condition: { op: 'eq', path: 'operation.kind', value: 'assembly' },
      });
      await this.ensureCompressionHook(manager, agentId, 'lilkagent-compression-default', 'context_compression_before');
      await this.ensureCompressionHook(manager, agentId, 'lilkagent-compression-limit-default', 'context_limit_reached');
      if (rtkToolId) {
        await this.ensureDefinition(manager, {
          sourceKind: 'lilkagent-rtk-tool-default',
          sourceId: agentId,
          ownerType: 'agent',
          ownerId: agentId,
          enabled: true,
          order: 0,
          event: 'tool_calling_after',
          actionKind: 'tool',
          referenceId: rtkToolId,
          config: { inputTemplate: '{"text":"{{tool.output}}"}' },
          condition: { op: 'eq', path: 'tool.name', value: 'run_shell' },
        });
      }
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-tool-failure-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 0,
        event: 'tool_calling_error',
        actionKind: 'agent',
        referenceId: IMPROVEMENT_MANAGER_AGENT_ID,
        config: {
          inputTemplate: LILKAGENT_TOOL_FAILURE_HOOK_PROMPT,
          engineSource: 'conversation',
          memoryScope: 'none',
          timeoutMs: 90_000,
        },
        condition: LILKAGENT_TOOL_FAILURE_CONDITION,
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-conversation-title-v2',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 50,
        event: 'session_end',
        actionKind: 'agent',
        referenceId: CONVERSATION_TITLER_AGENT_ID,
        config: {
          inputTemplate: CONVERSATION_TITLE_HOOK_PROMPT,
          engineSource: 'conversation',
          memoryScope: 'none',
          timeoutMs: 120_000,
        },
        condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-conversation-improvement-v2',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 55,
        event: 'session_end',
        actionKind: 'agent',
        referenceId: IMPROVEMENT_MANAGER_AGENT_ID,
        config: {
          inputTemplate: LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT,
          engineSource: 'conversation',
          memoryScope: 'project',
          timeoutMs: 180_000,
        },
        condition: LILKAGENT_PROJECT_IMPROVEMENT_CONDITION,
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-user-improvement-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 56,
        event: 'session_end',
        actionKind: 'agent',
        referenceId: IMPROVEMENT_MANAGER_AGENT_ID,
        config: {
          inputTemplate: LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT,
          engineSource: 'conversation',
          memoryScope: 'user',
          timeoutMs: 120_000,
        },
        condition: LILKAGENT_USER_IMPROVEMENT_CONDITION,
      });
    });
  }

  /** @deprecated User extraction now ships on the lilkagent agent defaults. */
  async ensureUserMemory(_userId: string): Promise<void> {}

  private async deprecateSupersededDefaults(manager: EntityManager, agentId: string): Promise<void> {
    const repo = manager.getRepository(HookDefinitionEntity);
    const scoped = await repo.find({ where: { ownerType: 'agent', ownerId: agentId } });
    for (const legacyKind of LEGACY_LILKAGENT_HOOK_SOURCE_KINDS) {
      for (const hook of scoped) {
        if (hook.migrationSource?.kind !== legacyKind || hook.migrationSource.id !== agentId || !hook.enabled) continue;
        await repo.save({ ...hook, enabled: false, revision: hook.revision + 1 });
      }
    }
  }

  private async resolveLilkagentId(projectId: string): Promise<string | null> {
    const tables = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_entity'")) as Array<{ name: string }>;
    if (!tables.length) return null;
    const rows = (await this.dataSource.query('SELECT id, name FROM agent_entity WHERE scopeProjectId = ?', [projectId])) as Array<{
      id: string;
      name: string;
    }>;
    const normalizedLegacy = new Set(LILKAGENT_LEGACY_AGENT_NAMES.map((name) => name.toLowerCase()));
    const match =
      rows.find((row) => row.name.toLowerCase() === LILKAGENT_NAME.toLowerCase()) ?? rows.find((row) => normalizedLegacy.has(row.name.toLowerCase()));
    return match?.id ?? null;
  }

  private async ensureCompressionHook(manager: EntityManager, agentId: string, sourceKind: string, event: HookEventName): Promise<void> {
    await this.ensureDefinition(manager, {
      sourceKind,
      sourceId: agentId,
      ownerType: 'agent',
      ownerId: agentId,
      enabled: true,
      order: 100,
      event,
      actionKind: 'agent',
      referenceId: CONTEXT_COMPRESSOR_AGENT_ID,
      config: { engineSource: 'conversation' },
      condition: { op: 'eq', path: 'operation.kind', value: 'compression' },
    });
  }

  private async resolveRtkToolId(manager: EntityManager): Promise<string | null> {
    const tables = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='tools'")) as Array<{ name: string }>;
    if (!tables.length) return null;
    const rows = (await manager.query('SELECT id FROM tools WHERE name = ? LIMIT 1', ['rtk_filter_text'])) as Array<{ id: string }>;
    return rows[0]?.id ?? null;
  }

  private async ensureSchema(): Promise<void> {
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_definition_entity" ("id" varchar PRIMARY KEY NOT NULL, "ownerType" varchar NOT NULL, "ownerId" varchar NOT NULL, "event" varchar NOT NULL, "resolution" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "revision" integer NOT NULL DEFAULT (1), "migrationSource" text, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
    );
    await this.dataSource.query(
      `CREATE INDEX IF NOT EXISTS "IDX_hook_definition_scope_event" ON "hook_definition_entity" ("ownerType", "ownerId", "event", "resolution", "order")`,
    );
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_action_entity" ("id" varchar PRIMARY KEY NOT NULL, "hookDefinitionId" varchar NOT NULL, "kind" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "config" text NOT NULL, "failurePolicy" text NOT NULL, "revision" integer NOT NULL DEFAULT (1), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), FOREIGN KEY ("hookDefinitionId") REFERENCES "hook_definition_entity" ("id") ON DELETE CASCADE)`,
    );
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS "IDX_hook_action_order" ON "hook_action_entity" ("hookDefinitionId", "order", "id")`);
  }

  private async ensureDefinition(
    manager: EntityManager,
    input: {
      sourceKind: string;
      sourceId: string;
      ownerType: HookOwnerType;
      ownerId: string;
      enabled: boolean;
      order: number;
      event: HookEventName;
      actionKind: 'transform' | 'retrieval' | 'agent' | 'tool' | 'agency';
      referenceId: string;
      config: Record<string, unknown>;
      condition?: HookCondition;
    },
  ): Promise<void> {
    if (await isLilkagentDefaultDismissed(manager, input.sourceKind, input.sourceId)) return;

    const scoped = await manager.getRepository(HookDefinitionEntity).find({
      where: { ownerType: input.ownerType, ownerId: input.ownerId },
    });
    const existing = scoped.find((hook) => hook.migrationSource?.kind === input.sourceKind && hook.migrationSource.id === input.sourceId);
    if (existing) {
      const legacy = LEGACY_IMPROVEMENT_HOOK_DEFAULTS[input.sourceKind];
      if (
        legacy &&
        existing.revision === 1 &&
        existing.enabled &&
        existing.event === input.event &&
        existing.resolution === 'compose' &&
        existing.order === input.order &&
        !existing.decisionPrelude &&
        isDeepStrictEqual(existing.condition, legacy.condition)
      ) {
        const actions = await manager.getRepository(HookActionEntity).find({ where: { hookDefinitionId: existing.id } });
        const action = actions.length === 1 ? actions[0] : undefined;
        const expectedLegacy = action
          ? this.buildActionConfig(action.id, {
              ...input,
              config: { ...input.config, inputTemplate: legacy.prompt },
            })
          : undefined;
        if (
          action &&
          action.revision === 1 &&
          action.enabled &&
          action.kind === input.actionKind &&
          action.order === 0 &&
          !action.condition &&
          isDeepStrictEqual(action.failurePolicy, { kind: 'stop' }) &&
          isDeepStrictEqual(action.config, expectedLegacy)
        ) {
          await manager.getRepository(HookActionEntity).save({
            ...action,
            config: this.buildActionConfig(action.id, input) as HookActionEntity['config'],
            revision: 2,
          });
          await manager.getRepository(HookDefinitionEntity).save({
            ...existing,
            condition: input.condition ?? null,
            revision: 2,
          });
        }
      }
      if (input.sourceKind === 'lilkagent-conversation-title-v2' && existing.revision === 1) {
        const actions = await manager.getRepository(HookActionEntity).find({ where: { hookDefinitionId: existing.id } });
        for (const action of actions)
          if (action.revision === 1 && action.failurePolicy.kind === 'stop') {
            await manager.getRepository(HookActionEntity).update(action.id, { failurePolicy: { kind: 'continue' }, revision: 2 });
            await manager.getRepository(HookDefinitionEntity).update(existing.id, { revision: existing.revision + 1 });
          }
      }
      if (input.sourceKind.startsWith('lilkagent-compression') && input.config.engineSource === 'conversation') {
        const actions = await manager.getRepository(HookActionEntity).find({ where: { hookDefinitionId: existing.id } });
        const action = actions.length === 1 ? actions[0] : undefined;
        if (action?.kind === 'agent' && action.config.kind === 'agent' && !('engineSource' in action.config)) {
          await manager.getRepository(HookActionEntity).save({
            ...action,
            config: this.buildActionConfig(action.id, input) as HookActionEntity['config'],
            revision: Math.max(action.revision, 1) + 1,
          });
        }
      }
      return;
    }

    const definition = await manager.getRepository(HookDefinitionEntity).save({
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      event: input.event,
      resolution: 'compose',
      enabled: input.enabled,
      order: input.order,
      condition: input.condition ?? null,
      revision: 1,
      migrationSource: { kind: input.sourceKind, id: input.sourceId },
    });
    const actionId = randomUUID();
    await manager.getRepository(HookActionEntity).save({
      hookDefinitionId: definition.id,
      kind: input.actionKind,
      enabled: input.enabled,
      order: 0,
      condition: null,
      revision: 1,
      config: this.buildActionConfig(actionId, input),
      failurePolicy: { kind: input.sourceKind === 'lilkagent-conversation-title-v2' || input.actionKind !== 'agent' ? 'continue' : 'stop' },
    } as never);
  }

  private buildActionConfig(actionId: string, input: { actionKind: string; referenceId: string; config: Record<string, unknown>; enabled: boolean }) {
    const common = { id: actionId, kind: input.actionKind, enabled: input.enabled, order: 0, condition: null };
    if (input.actionKind === 'agent') {
      const engineSource = input.config.engineSource === 'conversation' ? 'conversation' : undefined;
      return {
        ...common,
        agent: { type: 'agent', id: input.referenceId },
        inputTemplate: String(input.config.inputTemplate ?? CONTEXT_COMPRESSION_INPUT_PROMPT),
        ...(engineSource ? { engineSource } : {}),
        memoryScope: input.config.memoryScope ?? 'none',
        timeoutMs: Number(input.config.timeoutMs ?? 120_000),
      };
    }
    if (input.actionKind === 'agency') {
      return {
        ...common,
        agency: { type: 'agency', id: input.referenceId },
        inputTemplate: String(input.config.inputTemplate ?? ''),
        awaitResult: input.config.awaitResult === true,
        memoryScope: input.config.memoryScope ?? 'none',
        timeoutMs: Number(input.config.timeoutMs ?? 120_000),
      };
    }
    if (input.actionKind === 'tool') {
      return {
        ...common,
        tool: { type: 'tool', id: input.referenceId },
        inputTemplate: String(input.config.inputTemplate ?? '{}'),
      };
    }
    if (input.actionKind === 'transform') {
      return {
        ...common,
        transform: { type: 'transform', id: input.referenceId },
        config: input.config,
      };
    }
    const limit = input.referenceId === 'agents-md' ? 10 : input.referenceId === 'project-chronicles' ? 5 : 8;
    return {
      ...common,
      source: { type: 'retrieval', id: input.referenceId },
      queryTemplate: '{{prompt}}',
      limit,
    };
  }
}

/** @deprecated Use {@link ProjectHookDefaultsService}. */
export { ProjectHookDefaultsService as LegacyHookStateMigrationSeed };
