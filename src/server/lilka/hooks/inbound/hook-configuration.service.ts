import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { EffectiveHookPlanResolver } from '@/server/lilka/hooks/application/planning';
import type { HookPlanDefinition } from '@/server/lilka/hooks/application/planning/effective-hook-plan-resolver';
import { HookConfigurationRepository, HookRevisionConflictError } from '@/server/lilka/hooks/domain';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { hookToPortableYaml, type PortableHookDefinitionRecord, portableHookName } from '@/server/shared/dotagents';
import { HookActionConfigSchema, HookActionGraphSchema, type HookEventName } from '@/server/shared/hooks';
import type { UUID } from '@/server/shared/types/uuid';
import { HookDotAgentsService } from '../application/services/hook-dotagents.service';
import { HookMigrationDiagnosticEntity } from '../domain/entities/hook-migration-diagnostic.entity';
import { RegisteredSkillScriptCatalog, validateScriptArguments } from '../outbound/actions/registered-skill-script.catalog';
import { type HookDefinitionDraft, HookDefinitionDraftSchema } from './dtos/hook-configuration.dto';

@Injectable()
export class HookConfigurationService {
  private readonly repository: HookConfigurationRepository;
  private readonly resolver = new EffectiveHookPlanResolver();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly skillScripts?: SkillScriptService,
    private readonly skillFileSync?: SkillFileSyncService,
    private readonly dotagents?: HookDotAgentsService,
  ) {
    this.repository = new HookConfigurationRepository(dataSource);
  }

  async validate(actorId: string, draft: HookDefinitionDraft) {
    const draftParsed = HookDefinitionDraftSchema.safeParse(draft);
    if (!draftParsed.success) {
      return {
        valid: false,
        diagnostics: draftParsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.message })),
      };
    }
    const parsed = HookActionGraphSchema.safeParse(
      draft.actions.map((action) => ({
        action: action.config,
        failurePolicy: action.failurePolicy,
      })),
    );
    const diagnostics = parsed.success ? [] : parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.message }));
    try {
      await this.assertOwner(actorId, draft.owner);
    } catch (error) {
      diagnostics.push({ path: 'owner', code: (error as Error).message });
      return { valid: false, diagnostics };
    }
    if (parsed.success) {
      for (const [index, action] of draft.actions.entries()) {
        try {
          await this.assertActionReference(actorId, draft.owner, action.config);
        } catch (error) {
          diagnostics.push({ path: `${index}.action.${action.config.kind}`, code: (error as Error).message });
        }
      }
    }
    return { valid: diagnostics.length === 0, diagnostics };
  }

  async readDefinition(actorId: string, id: string) {
    // `.agents` is the source for reads; mutation paths still resolve the
    // SQLite row they update.
    const fromFiles = this.dotagents ? await this.dotagents.findDefinitionById(id).catch(() => null) : null;
    if (fromFiles) {
      await this.assertOwner(actorId, { type: fromFiles.ownerType, id: fromFiles.ownerId });
      return fromFiles as never;
    }
    return this.owned(actorId, id);
  }

  async list(actorId: string, owner: HookDefinitionDraft['owner']) {
    await this.assertOwner(actorId, owner);
    return (await this.listEffective(owner.type, owner.id)) as unknown as Awaited<ReturnType<HookConfigurationRepository['listForOwner']>>;
  }

  /**
   * `.agents` owns the definitions; SQLite only contributes rows that were not
   * imported yet (legacy data during the transition).
   */
  private async listEffective(ownerType: HookDefinitionDraft['owner']['type'], ownerId: string): Promise<HookPlanDefinition[]> {
    const persisted = await this.repository.listForOwner(ownerType, ownerId);
    const fromFiles = this.dotagents ? await this.dotagents.listOwnerDefinitions({ type: ownerType, id: ownerId }).catch(() => []) : [];
    const fileIds = new Set(fromFiles.map((definition) => definition.id));
    return [...fromFiles, ...persisted.filter((definition) => !fileIds.has(definition.id))] as unknown as HookPlanDefinition[];
  }

  async create(actorId: string, draft: HookDefinitionDraft) {
    await this.assertOwner(actorId, draft.owner);
    await this.assertReferences(draft);
    const created = await this.repository.createDefinition(
      {
        ownerType: draft.owner.type,
        ownerId: draft.owner.id,
        event: draft.event,
        resolution: draft.resolution,
        enabled: draft.enabled,
        order: draft.order,
        condition: draft.condition,
        decisionPrelude: draft.decisionPrelude ?? null,
        revision: 1,
        migrationSource: null,
      },
      draft.actions.map(({ config, failurePolicy, parallel }) => ({
        id: config.id,
        kind: config.kind,
        enabled: config.enabled,
        order: config.order,
        parallel,
        condition: config.condition,
        config,
        failurePolicy,
        revision: 1,
      })),
    );
    await this.syncDotAgents(created);
    return created;
  }

  async update(actorId: string, id: string, expectedRevision: number, draft: HookDefinitionDraft) {
    const current = await this.owned(actorId, id);
    if (current.ownerType !== draft.owner.type || current.ownerId !== draft.owner.id) throw new ForbiddenException('HOOK_OWNER_IMMUTABLE');
    await this.assertReferences(draft);
    try {
      const updated = await this.repository.replaceDefinition(
        id,
        expectedRevision,
        {
          event: draft.event,
          resolution: draft.resolution,
          enabled: draft.enabled,
          order: draft.order,
          condition: draft.condition,
          decisionPrelude: draft.decisionPrelude ?? null,
        },
        draft.actions.map(({ config, failurePolicy, parallel }) => ({
          id: config.id,
          kind: config.kind,
          enabled: config.enabled,
          order: config.order,
          parallel,
          condition: config.condition,
          config,
          failurePolicy,
          revision: 1,
        })),
      );
      await this.clearMigrationDiagnostics(current as never);
      await this.syncDotAgents(updated);
      // A definition read from a YAML with a custom name is updated in place.
      const source = await this.fileDefinition(id);
      if (source?.sourcePath)
        await this.dotagents?.overwriteHookFile(source.sourcePath, hookToPortableYaml(updated as never)).catch(() => undefined);
      return updated;
    } catch (error) {
      if (error instanceof HookRevisionConflictError) throw new ConflictException(error.message);
      throw error;
    }
  }

  async delete(actorId: string, id: string, expectedRevision: number) {
    const current = await this.owned(actorId, id);
    try {
      await this.repository.deleteDefinition(id, expectedRevision);
      await this.clearMigrationDiagnostics(current as never);
      await this.dotagents?.removeHook(current as never).catch(() => undefined);
      const source = await this.fileDefinition(id);
      if (source?.sourcePath) await this.dotagents?.removeHookFile(source.sourcePath).catch(() => undefined);
    } catch (error) {
      if (error instanceof HookRevisionConflictError) throw new ConflictException(error.message);
      throw error;
    }
    return { success: true };
  }

  async preview(
    actorId: string,
    input: {
      owners: Record<'user' | 'project' | 'agent', string>;
      event: HookEventName;
      metadata: Record<string, unknown>;
      draft?: HookDefinitionDraft;
      replaceDefinitionId?: string;
    },
  ) {
    await this.assertOwner(
      actorId,
      input.owners.project === '00000000-0000-0000-0000-000000000000' ? { type: 'user', id: input.owners.user } : { type: 'project', id: input.owners.project },
    );
    if (input.draft) {
      if (input.draft.owner.id !== input.owners[input.draft.owner.type]) throw new ForbiddenException('HOOK_PREVIEW_OWNER_MISMATCH');
      await this.assertOwner(actorId, input.draft.owner);
      if (input.draft.event !== input.event) {
        throw new ForbiddenException('HOOK_PREVIEW_EVENT_MISMATCH');
      }
    }
    const definitions: HookPlanDefinition[] = (
      await Promise.all((['user', 'project', 'agent'] as const).map((ownerType) => this.listEffective(ownerType, input.owners[ownerType])))
    ).flat();
    if (input.draft) {
      const replaced = input.replaceDefinitionId ? definitions.find((item) => item.id === input.replaceDefinitionId) : null;
      if (input.replaceDefinitionId && (!replaced || replaced.ownerType !== input.draft.owner.type || replaced.ownerId !== input.draft.owner.id)) {
        throw new ForbiddenException('HOOK_PREVIEW_REPLACEMENT_FORBIDDEN');
      }
      const draft = input.draft;
      definitions.push({
        id: input.replaceDefinitionId ?? 'draft',
        ownerType: draft.owner.type,
        ownerId: draft.owner.id,
        event: draft.event,
        resolution: draft.resolution,
        enabled: draft.enabled,
        order: draft.order,
        condition: draft.condition,
        decisionPrelude: draft.decisionPrelude ?? null,
        revision: replaced?.revision ?? 0,
        actions: draft.actions.map(({ config, failurePolicy, parallel }) => ({
          id: config.id,
          enabled: config.enabled,
          order: config.order,
          parallel,
          revision: 0,
          condition: config.condition ?? null,
          config,
          failurePolicy,
        })),
      });
      if (replaced) definitions.splice(definitions.indexOf(replaced), 1);
    }
    return this.resolver.resolve({
      event: input.event,
      owners: input.owners,
      metadata: input.metadata,
      definitions,
    });
  }

  async executions(
    actorId: string,
    projectId: string,
    cursor = '0',
    limit = 50,
    scope?: { conversationId?: string; taskId?: string; generationRunId?: string },
  ) {
    await this.assertOwner(actorId, { type: 'project', id: projectId });
    const offset = Number(cursor);
    const query = this.dataSource
      .getRepository(TraceEventEntity)
      .createQueryBuilder('event')
      .innerJoin(ExecutionTraceEntity, 'trace', 'trace.id = event.traceId')
      .where('trace.projectId = :projectId', { projectId })
      .andWhere("event.type LIKE 'hook.%'");
    if (scope?.conversationId) query.andWhere('trace.conversationId = :conversationId', { conversationId: scope.conversationId });
    if (scope?.taskId) query.andWhere('trace.taskId = :taskId', { taskId: scope.taskId });
    if (scope?.generationRunId) query.andWhere('trace.generationRunId = :generationRunId', { generationRunId: scope.generationRunId });
    const rows = await query
      .orderBy('event.occurredAt', 'DESC')
      .addOrderBy('event.sequence', 'DESC')
      .addOrderBy('event.id', 'DESC')
      .skip(offset)
      .take(limit + 1)
      .getMany();
    const items = rows.slice(0, limit).map((row) => ({
      id: row.id,
      traceId: row.traceId,
      type: row.type,
      status: row.status ?? null,
      occurredAt: row.occurredAt.toISOString(),
      payload: redact(row.payload),
    }));
    return {
      items,
      nextCursor: rows.length > limit ? String(offset + items.length) : null,
    };
  }

  async listDotAgentsFiles(actorId: string, projectId: string) {
    await this.assertProjectOwner(actorId, projectId);
    if (!this.dotagents) return { files: [] };
    return { files: await this.dotagents.listFiles(projectId) };
  }

  async exportDotAgentsProject(actorId: string, projectId: string) {
    await this.assertProjectOwner(actorId, projectId);
    if (!this.dotagents) return { exported: 0, files: [] };
    return this.dotagents.exportProject(projectId);
  }

  async importDotAgentsHooks(actorId: string, projectId: string) {
    await this.assertProjectOwner(actorId, projectId);
    if (!this.dotagents) return { imported: 0, created: 0, diagnostics: [{ name: '', error: 'HOOK_DOTAGENTS_UNAVAILABLE' }] };
    return this.dotagents.importAll(projectId, { userOwnerId: actorId });
  }

  async writeDotAgentsHook(actorId: string, projectId: string, name: string, yaml: string, expectedYaml?: string) {
    await this.assertProjectOwner(actorId, projectId);
    if (!this.dotagents) throw new NotFoundException('HOOK_DOTAGENTS_UNAVAILABLE');
    const file = await this.dotagents.writeFile(projectId, name, yaml, { expectedYaml });
    const imported = await this.dotagents.importFile(projectId, file.name, file.yaml, { userOwnerId: actorId });
    return { ...file, imported };
  }

  async exportDotAgentsHook(actorId: string, id: string) {
    const definition = await this.owned(actorId, id);
    if (!this.dotagents) throw new NotFoundException('HOOK_DOTAGENTS_UNAVAILABLE');
    return this.dotagents.exportHook(definition as never);
  }

  async diagnostics(actorId: string, owner: HookDefinitionDraft['owner']) {
    const rows = await this.list(actorId, owner);
    const native = rows.flatMap((row) =>
      row.migrationSource
        ? [
            {
              source: `${row.migrationSource.kind}:${row.migrationSource.id}`,
              status: row.enabled ? 'enabled' : 'disabled',
              diagnostic: null as string | null,
            },
          ]
        : [],
    );
    const definitions = new Set(rows.map((row) => row.id));
    const diagnostics = await this.dataSource.getRepository(HookMigrationDiagnosticEntity).find({ where: { ownerId: owner.id } });
    return [
      ...native,
      ...diagnostics
        .filter(
          (diagnostic) =>
            (diagnostic.sourceKind === 'deterministic-hooks' && definitions.has(diagnostic.sourceId)) ||
            (diagnostic.sourceKind === 'portable-project-hook' &&
              rows.some((row) => row.migrationSource?.kind === 'snapshot-hook' && diagnostic.sourceId.startsWith(`${row.migrationSource.id}:`))),
        )
        .map((row) => ({
          source: `hook:${row.sourceId}`,
          status: 'review_required',
          diagnostic: row.code,
        })),
    ];
  }

  /** DB is authoritative for the runtime; the YAML projection is best-effort after commit. */
  /** Mirrors every CRUD write into the owner's `.agents/hooks` YAML (user, project or agent). */
  private async syncDotAgents(definition: unknown): Promise<void> {
    const record = definition as PortableHookDefinitionRecord;
    await this.dotagents
      ?.writeOwnerHook({
        owner: { type: record.ownerType, id: record.ownerId },
        name: `${portableHookName(record)}.yaml`,
        yaml: hookToPortableYaml(record),
      })
      .catch(() => undefined);
  }

  private async clearMigrationDiagnostics(definition: { id: string; ownerId: string; migrationSource: { kind: string; id: string } | null }) {
    const diagnostics = this.dataSource.getRepository(HookMigrationDiagnosticEntity);
    await diagnostics.delete({ sourceKind: 'deterministic-hooks', sourceId: definition.id });
    if (definition.migrationSource?.kind !== 'snapshot-hook') return;
    const prefix = `${definition.migrationSource.id}:`;
    const records = await diagnostics.find({ where: { sourceKind: 'portable-project-hook', ownerId: definition.ownerId } });
    const ids = records.filter((row) => row.sourceId.startsWith(prefix)).map((row) => row.id);
    if (ids.length) await diagnostics.delete(ids);
  }

  /** The file-backed definition for an id, when `.agents` has one. */
  private async fileDefinition(id: string): Promise<HookPlanDefinition | null> {
    return this.dotagents ? this.dotagents.findDefinitionById(id).catch(() => null) : null;
  }

  private async owned(actorId: string, id: string) {
    const definition = await this.repository.findDefinition(id);
    if (!definition) throw new NotFoundException('HOOK_NOT_FOUND');
    await this.assertOwner(actorId, {
      type: definition.ownerType,
      id: definition.ownerId,
    });
    return definition;
  }

  private async assertOwner(actorId: string, owner: HookDefinitionDraft['owner']) {
    if (owner.type === 'user') {
      if (owner.id !== actorId) throw new ForbiddenException('HOOK_OWNER_FORBIDDEN');
      return;
    }
    if (owner.type === 'project') {
      await this.assertProjectOwner(actorId, owner.id);
      return;
    }
    const agent = await this.dataSource.getRepository(AgentEntity).findOneBy({ id: owner.id as UUID });
    if (!agent || !agent.scopeProjectId) throw new ForbiddenException('HOOK_OWNER_FORBIDDEN');
    await this.assertOwner(actorId, {
      type: 'project',
      id: agent.scopeProjectId,
    });
  }

  private async assertProjectOwner(actorId: string, projectId: string) {
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId });
    if (!project) throw new ForbiddenException('HOOK_OWNER_FORBIDDEN');
    if (project.ownerId === actorId) return;
    if (project.ownerId === null) throw new ForbiddenException('HOOK_OWNER_LEGACY_UNVERIFIED');
    throw new ForbiddenException('HOOK_OWNER_FORBIDDEN');
  }

  private async assertReferences(draft: HookDefinitionDraft) {
    for (const { config } of draft.actions) {
      await this.assertActionReference('', draft.owner, HookActionConfigSchema.parse(config));
    }
  }

  private assertActionReference(actorId: string, owner: HookDefinitionDraft['owner'], config: HookDefinitionDraft['actions'][number]['config']): Promise<void> {
    if (config.kind === 'script') return this.assertScriptReference(actorId, owner, config.script.id, config.args);
    if (config.kind === 'agent') return this.assertAgentReference(owner, config.agent.id);
    if (config.kind === 'agency') return this.assertAgencyReference(owner, config.agency.id);
    if (config.kind === 'tool') return this.assertToolReference(owner, config.tool.id);
    if (config.kind === 'mcp') return this.assertMcpReference(owner, config.server.id);
    return Promise.resolve();
  }

  private async assertAgencyReference(owner: HookDefinitionDraft['owner'], id: string) {
    const projectId = await this.ownerProjectId(owner);
    const agency = await this.dataSource.getRepository(AgencyEntity).findOneBy({ id: id as UUID });
    if (!agency || (agency.projectId && agency.projectId !== projectId)) throw new NotFoundException('HOOK_REFERENCE_UNAVAILABLE');
  }

  private async assertAgentReference(owner: HookDefinitionDraft['owner'], id: string) {
    if (owner.type === 'agent' && owner.id === id) throw new ConflictException('HOOK_AGENT_RECURSION');
    const projectId = await this.ownerProjectId(owner);
    const agent = await this.dataSource.getRepository(AgentEntity).findOneBy({ id: id as UUID });
    if (!agent || (agent.scopeProjectId && agent.scopeProjectId !== projectId)) throw new NotFoundException('HOOK_REFERENCE_UNAVAILABLE');
    for (const engine of agent.executionSequence ?? []) {
      const exists =
        engine.type === 'model'
          ? await this.dataSource.getRepository(ModelEntity).exist({ where: { id: engine.id as UUID } })
          : await this.dataSource.getRepository(AcpProviderEntity).exist({ where: { id: engine.id as UUID } });
      if (!exists) throw new NotFoundException('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
    }
  }

  private async assertToolReference(owner: HookDefinitionDraft['owner'], id: string) {
    const projectId = await this.ownerProjectId(owner);
    const tool = await this.dataSource.getRepository(ToolEntity).findOneBy({ id });
    if (!tool || (tool.projectId && tool.projectId !== projectId)) throw new NotFoundException('HOOK_REFERENCE_UNAVAILABLE');
  }

  private async assertMcpReference(owner: HookDefinitionDraft['owner'], id: string) {
    const projectId = await this.ownerProjectId(owner);
    const server = await this.dataSource.getRepository(McpEntity).findOneBy({ id: id as UUID });
    if (!server || (server.originProjectId && server.originProjectId !== projectId)) throw new NotFoundException('HOOK_REFERENCE_UNAVAILABLE');
  }

  private async assertScriptReference(actorId: string, owner: HookDefinitionDraft['owner'], reference: string, args: string[]) {
    if (!this.skillScripts || !this.skillFileSync) throw new NotFoundException('HOOK_SCRIPT_CATALOG_UNAVAILABLE');
    const catalog = new RegisteredSkillScriptCatalog(this.dataSource, this.skillScripts, this.skillFileSync);
    const found = await catalog.registration(reference);
    if (!found) throw new NotFoundException('HOOK_SCRIPT_NOT_FOUND');
    const projectId = await this.ownerProjectId(owner);
    if (found.skill.originProjectId && found.skill.originProjectId !== projectId) throw new ForbiddenException('HOOK_SCRIPT_SCOPE_FORBIDDEN');
    if (!validateScriptArguments(args, found.script.arguments)) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
    if (actorId) await this.assertOwner(actorId, owner);
  }
  private async ownerProjectId(owner: HookDefinitionDraft['owner']): Promise<string | null> {
    if (owner.type === 'project') return owner.id;
    if (owner.type !== 'agent') return null;
    const agent = await this.dataSource.getRepository(AgentEntity).findOneBy({ id: owner.id as UUID });
    return agent?.scopeProjectId ?? null;
  }
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      /secret|token|password|memory|content/i.test(key) ? '[REDACTED]' : redact(item),
    ]),
  );
}
