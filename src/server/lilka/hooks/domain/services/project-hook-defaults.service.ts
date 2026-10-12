import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { LILKAGENT_LEGACY_AGENT_NAMES, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { CONTEXT_COMPRESSION_INPUT_PROMPT, CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import type { HookEventName } from '@/server/shared/hooks';
import { HookActionEntity } from '../entities/hook-action.entity';
import { HookDefinitionEntity } from '../entities/hook-definition.entity';
import { isLilkagentDefaultDismissed } from './lilkagent-hook-default-dismissal';

const CONVERSATION_TITLES_AGENCY_NAME = 'Conversation Titles';
const CONVERSATION_TITLE_HOOK_PROMPT =
  'Generate a concise conversation title. The conversation id is {{conversation.id}}. Read that persisted conversation, then update its title exactly once when there is a meaningful user goal.';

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

  async ensureForLilkagent(agentId: string, projectId: string): Promise<void> {
    await this.ensureSchema();
    await this.dataSource.transaction(async (manager) => {
      const rtkToolId = await this.resolveRtkToolId(manager);
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-memory-extraction-project-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 0,
        event: 'agent_message_after',
        actionKind: 'transform',
        referenceId: 'memory-extraction',
        config: { scope: 'project' },
        condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
      });
      await this.ensureDefinition(manager, {
        sourceKind: 'lilkagent-memory-extraction-user-default',
        sourceId: agentId,
        ownerType: 'agent',
        ownerId: agentId,
        enabled: true,
        order: 5,
        event: 'agent_message_after',
        actionKind: 'transform',
        referenceId: 'memory-extraction',
        config: { scope: 'user' },
        condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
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
      const titleAgencyId = await this.resolveConversationTitleAgencyId(manager, projectId);
      if (titleAgencyId) {
        await this.ensureDefinition(manager, {
          sourceKind: 'lilkagent-conversation-title-default',
          sourceId: agentId,
          ownerType: 'agent',
          ownerId: agentId,
          enabled: true,
          order: 50,
          event: 'session_end',
          actionKind: 'agency',
          referenceId: titleAgencyId,
          config: {
            inputTemplate: CONVERSATION_TITLE_HOOK_PROMPT,
            awaitResult: true,
            timeoutMs: 120_000,
            memoryScope: 'none',
          },
          condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
        });
      }
    });
  }

  /** @deprecated User extraction now ships on the lilkagent agent defaults. */
  async ensureUserMemory(_userId: string): Promise<void> {}

  private async resolveLilkagentId(projectId: string): Promise<string | null> {
    const tables = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_entity'")) as Array<{ name: string }>;
    if (!tables.length) return null;
    const rows = (await this.dataSource.query('SELECT id, name FROM agent_entity WHERE scopeProjectId = ?', [projectId])) as Array<{ id: string; name: string }>;
    const normalizedLegacy = new Set(LILKAGENT_LEGACY_AGENT_NAMES.map((name) => name.toLowerCase()));
    const match =
      rows.find((row) => row.name.toLowerCase() === LILKAGENT_NAME.toLowerCase()) ??
      rows.find((row) => normalizedLegacy.has(row.name.toLowerCase()));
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
      config: {},
      condition: { op: 'eq', path: 'operation.kind', value: 'compression' },
    });
  }

  private async resolveConversationTitleAgencyId(manager: EntityManager, projectId: string): Promise<string | null> {
    const tables = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='agency_entity'")) as Array<{ name: string }>;
    if (!tables.length) return null;
    const rows = (await manager.query('SELECT id FROM agency_entity WHERE projectId = ? AND name = ? LIMIT 1', [
      projectId,
      CONVERSATION_TITLES_AGENCY_NAME,
    ])) as Array<{ id: string }>;
    return rows[0]?.id ?? null;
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
      condition?: { op: 'eq'; path: 'operation.kind' | 'trigger.kind' | 'tool.name'; value: string };
    },
  ): Promise<void> {
    if (await isLilkagentDefaultDismissed(manager, input.sourceKind, input.sourceId)) return;

    const scoped = await manager.getRepository(HookDefinitionEntity).find({
      where: { ownerType: input.ownerType, ownerId: input.ownerId },
    });
    if (scoped.some((hook) => hook.migrationSource?.kind === input.sourceKind && hook.migrationSource.id === input.sourceId)) return;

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
      failurePolicy: { kind: input.actionKind === 'agent' ? 'stop' : 'continue' },
    } as never);
  }

  private buildActionConfig(actionId: string, input: { actionKind: string; referenceId: string; config: Record<string, unknown>; enabled: boolean }) {
    const common = { id: actionId, kind: input.actionKind, enabled: input.enabled, order: 0, condition: null };
    if (input.actionKind === 'agent') {
      return {
        ...common,
        agent: { type: 'agent', id: input.referenceId },
        inputTemplate: CONTEXT_COMPRESSION_INPUT_PROMPT,
        engineSource: 'conversation',
        memoryScope: 'none',
        timeoutMs: 120_000,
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
    return {
      ...common,
      source: { type: 'retrieval', id: input.referenceId },
      queryTemplate: '{{prompt}}',
      limit: input.referenceId === 'agents-md' ? 10 : 8,
    };
  }
}

/** @deprecated Use {@link ProjectHookDefaultsService}. */
export { ProjectHookDefaultsService as LegacyHookStateMigrationSeed };
