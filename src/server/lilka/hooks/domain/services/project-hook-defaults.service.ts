import { randomUUID } from 'node:crypto';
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
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { isDefaultHooksDisabled } from '@/server/shared/helpers/cli-runtime-flags.helper';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { HookCondition, HookEventName } from '@/server/shared/hooks';
import { HookActionEntity } from '../entities/hook-action.entity';
import { HookDefinitionEntity } from '../entities/hook-definition.entity';
import {
  LILKAGENT_MEMORY_EXTRACTION_CONDITION,
  LILKAGENT_PROJECT_IMPROVEMENT_CONDITION,
  LILKAGENT_TOOL_FAILURE_CONDITION,
  LILKAGENT_USER_IMPROVEMENT_CONDITION,
} from './lilkagent-default-hook-conditions';
import { isLilkagentDefaultDismissed } from './lilkagent-hook-default-dismissal';

type HookOwnerType = 'user' | 'project' | 'agent';

const DEFAULT_BACKGROUND_LLM_HOOK_SOURCE_KINDS = new Set([
  'lilkagent-memory-extraction-project-v2',
  'lilkagent-memory-extraction-user-v2',
  'lilkagent-tool-failure-default',
  'lilkagent-conversation-title-v2',
  'lilkagent-conversation-improvement-v2',
  'lilkagent-user-improvement-default',
]);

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

  /** Ensures safe global-scope defaults for the single global `lilkagent` (`projectId === null`). */
  async ensureForGlobalLilkagent(agentId: string): Promise<void> {
    await this.ensureSchema();
    await runSerializedTransaction(this.dataSource, async (manager) => {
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
      await this.ensureCompressionHook(manager, agentId, 'lilkagent-compression-default', 'context_compression_before');
      await this.ensureCompressionHook(manager, agentId, 'lilkagent-compression-limit-default', 'context_limit_reached');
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

  async ensureForLilkagent(agentId: string, _projectId: string): Promise<void> {
    await this.ensureSchema();
    await runSerializedTransaction(this.dataSource, async (manager) => {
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
      // RTK filtering is strictly opt-in; deactivate any previously auto-seeded row on existing databases.
      await this.disableExistingDefaultDefinition(manager, {
        sourceKind: 'lilkagent-rtk-tool-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
      });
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

  private async resolveLilkagentId(projectId: string): Promise<string | null> {
    const tables = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_entity'")) as Array<{ name: string }>;
    if (!tables.length) return null;
    const rows = (await this.dataSource.query('SELECT id, name FROM agent_entity WHERE scopeProjectId = ?', [projectId])) as Array<{
      id: string;
      name: string;
    }>;
    return rows.find((row) => row.name.toLowerCase() === LILKAGENT_NAME.toLowerCase())?.id ?? null;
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

  private isDefaultBackgroundHooksDisabled(): boolean {
    return isDefaultHooksDisabled();
  }

  private async disableExistingDefaultDefinition(
    manager: EntityManager,
    input: { sourceKind: string; sourceId: string; ownerType: HookOwnerType; ownerId: string },
  ): Promise<void> {
    const scoped = await manager.getRepository(HookDefinitionEntity).find({
      where: { ownerType: input.ownerType, ownerId: input.ownerId },
    });
    const matches = scoped.filter((hook) => hook.migrationSource?.kind === input.sourceKind && hook.migrationSource.id === input.sourceId);
    for (const existing of matches) {
      if (existing.enabled) {
        await manager.getRepository(HookDefinitionEntity).update(existing.id, { enabled: false });
      }
      await manager.getRepository(HookActionEntity).update({ hookDefinitionId: existing.id, enabled: true }, { enabled: false });
    }
  }

  private async findExistingDefaultDefinition(
    manager: EntityManager,
    input: { sourceKind: string; sourceId: string; ownerType: HookOwnerType; ownerId: string },
  ): Promise<HookDefinitionEntity | undefined> {
    const scoped = await manager.getRepository(HookDefinitionEntity).find({
      where: { ownerType: input.ownerType, ownerId: input.ownerId },
    });
    return scoped.find((hook) => hook.migrationSource?.kind === input.sourceKind && hook.migrationSource.id === input.sourceId);
  }

  private async migrateConversationTitleFailurePolicy(manager: EntityManager, existing: HookDefinitionEntity): Promise<void> {
    if (existing.revision !== 1) return;
    const actions = await manager.getRepository(HookActionEntity).find({ where: { hookDefinitionId: existing.id } });
    for (const action of actions) {
      if (action.revision !== 1 || action.failurePolicy.kind !== 'stop') continue;
      await manager.getRepository(HookActionEntity).update(action.id, { failurePolicy: { kind: 'continue' }, revision: 2 });
      await manager.getRepository(HookDefinitionEntity).update(existing.id, { revision: existing.revision + 1 });
    }
  }

  private async migrateCompressionEngineSource(
    manager: EntityManager,
    existing: HookDefinitionEntity,
    input: { actionKind: string; referenceId: string; config: Record<string, unknown>; enabled: boolean },
  ): Promise<void> {
    if (input.config.engineSource !== 'conversation') return;
    const actions = await manager.getRepository(HookActionEntity).find({ where: { hookDefinitionId: existing.id } });
    if (actions.length !== 1) return;
    const [action] = actions;
    if (action.kind !== 'agent' || action.config.kind !== 'agent' || 'engineSource' in action.config) return;
    await manager.getRepository(HookActionEntity).save({
      ...action,
      config: this.buildActionConfig(action.id, input) as HookActionEntity['config'],
      revision: Math.max(action.revision, 1) + 1,
    });
  }

  private async migrateExistingDefaultDefinition(
    manager: EntityManager,
    existing: HookDefinitionEntity,
    input: { sourceKind: string; actionKind: string; referenceId: string; config: Record<string, unknown>; enabled: boolean },
  ): Promise<void> {
    if (input.sourceKind === 'lilkagent-conversation-title-v2') {
      await this.migrateConversationTitleFailurePolicy(manager, existing);
    }
    if (input.sourceKind.startsWith('lilkagent-compression')) {
      await this.migrateCompressionEngineSource(manager, existing, input);
    }
  }

  private resolveDefaultFailurePolicyKind(sourceKind: string, actionKind: string): 'continue' | 'stop' {
    if (actionKind !== 'agent') return 'continue';
    if (sourceKind === 'lilkagent-conversation-title-v2' || sourceKind === 'lilkagent-user-improvement-default') {
      return 'continue';
    }
    return 'stop';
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
    if (this.isDefaultBackgroundHooksDisabled() && DEFAULT_BACKGROUND_LLM_HOOK_SOURCE_KINDS.has(input.sourceKind)) {
      await this.disableExistingDefaultDefinition(manager, input);
      return;
    }
    if (await isLilkagentDefaultDismissed(manager, input.sourceKind, input.sourceId)) return;

    const existing = await this.findExistingDefaultDefinition(manager, input);
    if (existing) {
      await this.migrateExistingDefaultDefinition(manager, existing, input);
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
      failurePolicy: { kind: this.resolveDefaultFailurePolicyKind(input.sourceKind, input.actionKind) },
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
