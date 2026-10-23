import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { CloneLocalProjectUseCase } from '@/server/lilka/projects/domain/use-cases/clone-local-project.use-case';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/domain/entities/hook-migration-diagnostic.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { PluginEntity } from '@/server/lilka/plugins/domain/entities/plugin.entity';
import { PluginAgentBindingEntity } from '@/server/lilka/plugins/domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from '@/server/lilka/plugins/domain/entities/plugin-component.entity';
import { PluginRequirementEntity } from '@/server/lilka/plugins/domain/entities/plugin-requirement.entity';
import { PluginVersionEntity } from '@/server/lilka/plugins/domain/entities/plugin-version.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import {
  ProjectWorkspaceBundleEntity,
  ProjectWorkspaceLineageEntity,
  ProjectWorkspacePromotionEntity,
  ProjectWorkspaceRevisionEntity,
  ProjectWorkspaceRevisionSetEntity,
} from '@/server/lilka/projects/domain/entities/project-workspace.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillFilesystemContract } from '@/server/lilka/skills/domain/contracts/skill-filesystem.contract';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { skillStorageKey } from '@/server/lilka/skills/domain/services/skill-storage-root';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { CustomToolPackEntity, CustomToolRevisionEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { ToolArtifactV1Schema, ToolPackArtifactV1Schema } from '@/server/shared/schemas/custom-tool.schema';
import { EMPTY_PROJECT_SNAPSHOT, type ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { lilkaSqliteTypeOrmRoot } from '../../../../shared/lilka-sqlite-test-db';

const now = '2026-08-19T12:00:00.000Z';

class LateFailingProjectRepositoryAdapter extends ProjectRepositoryAdapter {
  failAtFinalUpdate = false;

  override async update(id: string, data: Partial<ProjectEntity>): Promise<void> {
    await super.update(id, data);
    if (this.failAtFinalUpdate && data.lastSyncStatus === 'success') throw new Error('injected failure after complete snapshot apply');
  }
}

function comprehensiveSnapshot(name = 'Imported project'): ProjectSnapshot {
  return {
    schemaVersion: 6,
    meta: {
      name,
      emoji: '🧪',
      description: 'Every V6 collection',
      visibility: ProjectVisibility.PRIVATE,
      linkedAgentRefs: ['agent:main'],
      linkedAgencyRefs: ['agency:main', 'agency:source'],
    },
    harness: {
      providers: [
        {
          ref: 'provider:main',
          name: 'Imported provider',
          baseUrl: 'https://models.example.test/v1',
          authFields: [{ target: 'header', name: 'Authorization', prefix: 'Bearer ' }],
        },
      ],
      models: [
        {
          ref: 'model:main',
          providerRef: 'provider:main',
          name: 'imported-model',
          supportsTools: true,
          supportsStreaming: true,
          contextWindow: 128000,
          interactionKind: 'choice',
          inputModalities: ['text'],
          outputModalities: ['text'],
          remoteId: 'vendor/imported-model',
          pricePerMTokensIn: 1,
          pricePerMTokensOut: 2,
        },
      ],
      agents: [
        {
          ref: 'agent:main',
          name: 'Main agent',
          description: 'Comprehensive fixture agent',
          type: AgentType.INTERNAL,
          defaultResponses: [{ id: '11111111-1111-4111-8111-111111111111', label: 'Sem acesso', text: 'Não tenho acesso.' }],
          toolUseMode: AgentCapabilityMode.DISCOVERY,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
          mcpRefs: ['mcp:main'],
          skillRefs: ['skill:main'],
          toolPermissionRefs: [],
          modelRef: 'model:main',
        },
      ],
      agencies: [
        {
          ref: 'agency:main',
          name: 'Main agency',
          description: 'Target agency',
          entryStepRef: 'step:main',
          steps: [
            {
              ref: 'step:main',
              name: 'Execute',
              description: 'Execute work',
              stepKind: 'standard',
              agentRef: 'agent:main',
              subAgencyRef: 'agency:source',
              allowedNextStepRefs: ['step:final'],
              maxRetries: 1,
            },
            {
              ref: 'step:final',
              name: 'Finalizado',
              stepKind: 'final',
              allowedNextStepRefs: [],
              maxRetries: 0,
            },
          ],
          versions: [{ version: 0, snapshotJson: { fixture: true }, isCurrent: true }],
        },
        {
          ref: 'agency:source',
          name: 'Source agency',
          description: 'Trigger source agency',
          entryStepRef: null,
          steps: [],
          versions: [],
        },
      ],
      commands: [
        {
          ref: 'command:main',
          name: 'Run',
          description: 'Run command',
          inputTemplate: '{{input}}',
        },
      ],
      mcps: [
        {
          ref: 'mcp:main',
          name: 'Fixture MCP',
          tools: [
            {
              name: 'lookup',
              description: 'Lookup',
              parametersSchema: { type: 'object' },
            },
          ],
        },
      ],
      skills: [
        {
          ref: 'skill:main',
          name: 'Fixture skill',
          description: 'Skill',
          files: [{ path: 'SKILL.md', content: '# Skill' }],
        },
      ],
    },
    memories: {
      profile: {
        content: '# Project memory\n## Architecture and business behavior\nFixture project profile.',
        active: true,
        version: 2,
        source: 'test',
        updatedAt: now,
      },
      entries: [
        {
          ref: 'memory:main',
          title: 'Memory',
          content: 'Remember this',
          tags: ['fixture'],
          active: true,
          source: 'test',
          updatedAt: now,
        },
      ],
      scopeSetting: {
        enabled: true,
        maxContextEntries: 12,
        config: { mode: 'fixture' },
      },
    },
    conversations: {
      items: [
        {
          ref: 'conversation:main',
          title: 'Conversation',
          kind: ConversationKind.AGENCY,
          surface: ConversationSurface.CHAT,
          targetRef: 'agency:main',
          targetName: 'Main agency',
          pinned: true,
          updatedAt: now,
          messages: [
            {
              ref: 'message:main',
              role: MessageRole.USER,
              content: 'Hello',
              createdAt: now,
            },
          ],
        },
      ],
    },
    tasks: {
      items: [
        {
          ref: 'task:main',
          type: 'agency',
          status: TaskStatus.COMPLETED,
          input: 'Do it',
          output: 'Done',
          agencyRef: 'agency:main',
          createdAt: now,
          updatedAt: now,
        },
      ],
      comments: [
        {
          ref: 'comment:main',
          taskRef: 'task:main',
          type: 'status',
          authorType: 'agent',
          authorName: 'Main agent',
          body: 'Completed',
          evidence: [{ kind: 'file', ref: 'a.ts', label: 'change' }],
          createdAt: now,
        },
      ],
      traces: [
        {
          ref: 'trace:main',
          taskRef: 'task:main',
          conversationRef: 'conversation:main',
          status: 'completed',
          createdAt: now,
          completedAt: now,
        },
      ],
    },
    recordings: [
      {
        ref: 'recording:main',
        name: 'Recording',
        filename: '/private/source.mov',
        durationMs: 1000,
        fileSize: 2000,
        sources: [{ type: 'screen', label: 'Main' }],
        createdAt: now,
      },
    ],
    triggers: [
      {
        ref: 'trigger:main',
        type: 'agency-task-complete',
        name: 'Chained trigger',
        agencyRef: 'agency:main',
        agentRef: 'agent:main',
        sourceAgencyRef: 'agency:source',
        conversationRef: 'conversation:main',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
        runOnce: false,
      },
    ],
    improvements: [
      {
        ref: 'improvement:main',
        targetType: 'agent',
        targetRef: 'agent:main',
        title: 'Improve prompt',
        rationale: 'Fixture',
        proposedChange: { prompt: 'better' },
        validationPlan: 'Run test',
        riskAssessment: 'Low',
        status: 'approved',
        createdAt: now,
        updatedAt: now,
      },
    ],
    workspaces: {
      bundles: [{ ref: 'workspace-bundle:main', status: 'ready', schemaVersion: 1 }],
      lineages: [
        {
          ref: 'workspace-lineage:main',
          bundleRef: 'workspace-bundle:main',
          repositoryRelativePath: '.',
          destinationBranch: 'main',
          baseSha: 'base',
          continuationHeadSha: 'head',
          status: 'active',
          pendingFeedback: false,
        },
      ],
      revisionSets: [
        {
          ref: 'revision-set:main',
          bundleRef: 'workspace-bundle:main',
          status: 'ready',
          revisions: [{ repositoryRelativePath: '.', baseSha: 'base', headSha: 'head' }],
        },
      ],
      promotions: [
        {
          ref: 'promotion:main',
          lineageRef: 'workspace-lineage:main',
          revisionSetRef: 'revision-set:main',
          destinationBranch: 'main',
          promotedSha: null,
          status: 'pending',
        },
      ],
    },
  };
}

describe.serial('project snapshot comprehensive integration', () => {
  let moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
  let dataSource: DataSource;
  let applySnapshot: ApplyProjectSnapshotUseCase;
  let buildSnapshot: BuildProjectSnapshotUseCase;
  let projects: LateFailingProjectRepositoryAdapter;
  let project: ProjectEntity;

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()), LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }), GlobalModule, ProjectsModule],
    });
    builder.overrideProvider(ProjectRepository).useClass(LateFailingProjectRepositoryAdapter);
    moduleRef = await builder.compile();
    dataSource = moduleRef.get(DataSource);
    applySnapshot = moduleRef.get(ApplyProjectSnapshotUseCase);
    buildSnapshot = moduleRef.get(BuildProjectSnapshotUseCase);
    projects = (applySnapshot as unknown as { projects: LateFailingProjectRepositoryAdapter }).projects;
    project = await dataSource.getRepository(ProjectEntity).save({ name: 'Before', visibility: ProjectVisibility.PRIVATE });
  });

  it('atomically adopts a global agency into only one of two contending projects', async () => {
    const repo = dataSource.getRepository(ProjectEntity);
    const first = await repo.save({ name: `Adopt A ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const second = await repo.save({ name: `Adopt B ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const agency = await dataSource.getRepository(AgencyEntity).save({ name: `Adopt agency ${randomUUID()}`, description: 'Synthetic scoped adoption', projectId: null });
    try {
      const linker = moduleRef.get(LinkAgencyToProjectUseCase);
      const results = await Promise.allSettled([linker.execute({ projectId: first.id, agencyId: agency.id }), linker.execute({ projectId: second.id, agencyId: agency.id })]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const adopted = await dataSource.getRepository(AgencyEntity).findOneByOrFail({ id: agency.id });
      const links = await repo.findByIds([first.id, second.id]);
      expect(links.filter((p) => p.linkedAgencyIds?.includes(agency.id))).toHaveLength(1);
      expect(links.find((p) => p.linkedAgencyIds?.includes(agency.id))?.id).toBe(adopted.projectId!);
    } finally {
      await dataSource.getRepository(AgencyEntity).delete(agency.id);
      await repo.delete([first.id, second.id]);
    }
  });

  it('clones local legacy project hooks to new owned IDs and rolls creation back on apply failure', async () => {
    const source = await dataSource.getRepository(ProjectEntity).save({ name: `Clone legacy ${randomUUID()}`, ownerId: null, visibility: ProjectVisibility.PRIVATE });
    const originalHook = await dataSource.getRepository(HookDefinitionEntity).save({ ownerType: 'project', ownerId: source.id, event: 'user_message_before', resolution: 'compose', enabled: true, order: 0, revision: 1 });
    const clone = moduleRef.get(CloneLocalProjectUseCase);
    const fresh = await clone.execute(source.id, 'qa-owner');
    expect(fresh.ownerId).toBe('qa-owner');
    expect(fresh.localFolderPath).toBeNull();
    const copied = await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ ownerType: 'project', ownerId: fresh.id, event: 'user_message_before' });
    expect(copied.id).not.toBe(originalHook.id);
    expect((await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: source.id })).ownerId).toBeNull();
    const count = await dataSource.getRepository(ProjectEntity).count();
    projects.failAtFinalUpdate = true;
    try { await expect(clone.execute(source.id, 'qa-owner')).rejects.toThrow(); }
    finally { projects.failAtFinalUpdate = false; }
    expect(await dataSource.getRepository(ProjectEntity).count()).toBe(count);
  });

  afterAll(async () => {
    await moduleRef?.close();
  });

  const aggregateEntities = [
    AcpProviderEntity,
    AgentEntity,
    AgencyEntity,
    StepEntity,
    AgencyVersionEntity,
    CommandEntity,
    McpEntity,
    SkillEntity,
    SkillFileEntity,
    ProviderEntity,
    ModelEntity,
    ConversationEntity,
    MessageEntity,
    TaskEntity,
    TaskCommentEntity,
    ExecutionTraceEntity,
    RecordingEntity,
    TriggerEntity,
    ImprovementProposalEntity,
    ProjectSyncMappingEntity,
    ProjectWorkspaceBundleEntity,
    ProjectWorkspaceLineageEntity,
    ProjectWorkspaceRevisionSetEntity,
    ProjectWorkspaceRevisionEntity,
    ProjectWorkspacePromotionEntity,
  ] as const;

  async function counts() {
    return Object.fromEntries(await Promise.all(aggregateEntities.map(async (entity) => [entity.name, await dataSource.getRepository(entity).count()])));
  }

  async function seedPortableHook(projectId: string, options: { enabled?: boolean; limit?: number; reference?: string; fallback?: boolean } = {}) {
    const definitions = dataSource.getRepository(HookDefinitionEntity);
    const actions = dataSource.getRepository(HookActionEntity);
    const definition = await definitions.save(
      definitions.create({
        ownerType: 'project',
        ownerId: projectId,
        event: 'user_message_before',
        resolution: 'compose',
        enabled: options.enabled ?? true,
        order: 4,
        condition: { op: 'eq', path: 'trigger.kind', value: 'message' },
        revision: 1,
        migrationSource: null,
      }),
    );
    const firstId = randomUUID();
    const secondId = randomUUID();
    await actions.save(
      actions.create({
        id: firstId,
        hookDefinitionId: definition.id,
        kind: 'retrieval',
        enabled: true,
        order: 1,
        condition: null,
        revision: 1,
        config: {
          id: firstId,
          kind: 'retrieval',
          enabled: true,
          order: 1,
          condition: null,
          source: { type: 'retrieval', id: options.reference ?? 'retrieval:project-memory' },
          queryTemplate: '{{prompt}}',
          limit: options.limit ?? 8,
        },
        failurePolicy: options.fallback ? { kind: 'fallback', actionId: secondId } : { kind: 'continue' },
      }),
    );
    if (options.fallback)
      await actions.save(
        actions.create({
          id: secondId,
          hookDefinitionId: definition.id,
          kind: 'transform',
          enabled: true,
          order: 2,
          condition: null,
          revision: 1,
          config: { id: secondId, kind: 'transform', enabled: true, order: 2, condition: null, transform: { type: 'transform', id: 'rtk' }, config: {} },
          failurePolicy: { kind: 'continue' },
        }),
      );
    return definition;
  }

  async function portableRoundTrip(options: { enabled?: boolean; limit?: number; reference?: string; fallback?: boolean } = {}) {
    const source = await dataSource.getRepository(ProjectEntity).save({ name: `Hook source ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await seedPortableHook(source.id, options);
    const snapshot = await buildSnapshot.execute(source.id);
    const target = await dataSource.getRepository(ProjectEntity).save({ name: `Hook target ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(target.id, snapshot);
    return { source, target, snapshot };
  }

  it('observes real table metadata for every portable collection and its dependencies', () => {
    const refresh = new HarnessProjectionRefreshService({} as never, {} as never, {} as never, {} as never, {} as never, dataSource, {
      warn: () => undefined,
    } as never);
    const observed: string[] = [];
    let currentTable = '';
    refresh.invalidate = () => {
      observed.push(currentTable);
    };
    const portableEntities = [
      ...aggregateEntities.filter((entity) => entity !== ProjectSyncMappingEntity),
      ProjectEntity,
      ToolEntity,
      CustomToolPackEntity,
      CustomToolRevisionEntity,
      ToolCallPermissionEntity,
      PluginEntity,
      PluginVersionEntity,
      PluginComponentEntity,
      PluginAgentBindingEntity,
      PluginRequirementEntity,
    ];
    const expected = portableEntities.map((entity) => dataSource.getMetadata(entity).tableName);
    for (const tableName of expected) {
      currentTable = tableName;
      (refresh as any).captureMutation({
        metadata: { tableName },
        entity: {
          projectId: project.id,
          scopeType: 'project',
          scopeId: project.id,
        },
      });
    }
    expect(observed).toEqual(expected);
    refresh.onApplicationShutdown();
  });

  it('reapplies every portable collection idempotently with type-safe mappings and preserves all trigger references', async () => {
    const snapshot = comprehensiveSnapshot();
    await applySnapshot.execute(project.id, snapshot);
    const firstCounts = await counts();
    const firstMappings = await dataSource.getRepository(ProjectSyncMappingEntity).find({ order: { harnessRef: 'ASC' } });

    await applySnapshot.execute(project.id, snapshot);

    expect(await counts()).toEqual(firstCounts);
    const reappliedMappings = await dataSource.getRepository(ProjectSyncMappingEntity).find({ order: { harnessRef: 'ASC' } });
    expect(reappliedMappings.map(({ updatedAt: _updatedAt, ...mapping }) => mapping)).toEqual(
      firstMappings.map(({ updatedAt: _updatedAt, ...mapping }) => mapping),
    );
    expect(firstCounts).toMatchObject({
      AgentEntity: 1,
      AgencyEntity: 2,
      CommandEntity: 1,
      McpEntity: 1,
      SkillEntity: 1,
      SkillFileEntity: 1,
      ConversationEntity: 1,
      MessageEntity: 1,
      TaskEntity: 1,
      TaskCommentEntity: 1,
      ExecutionTraceEntity: 1,
      RecordingEntity: 1,
      TriggerEntity: 1,
      ImprovementProposalEntity: 1,
      ProviderEntity: 1,
      ModelEntity: 1,
      ProjectWorkspaceBundleEntity: 1,
      ProjectWorkspaceLineageEntity: 1,
      ProjectWorkspaceRevisionSetEntity: 1,
      ProjectWorkspaceRevisionEntity: 1,
      ProjectWorkspacePromotionEntity: 1,
    });

    const importedProvider = await dataSource.getRepository(ProviderEntity).findOneByOrFail({ name: 'Imported provider' });
    expect(importedProvider).toMatchObject({
      baseUrl: 'https://models.example.test/v1',
      configurationRequired: true,
    });
    expect(importedProvider.apiKey).toBeFalsy();
    expect(importedProvider.authFields?.[0]).toMatchObject({
      name: 'Authorization',
      value: '',
    });
    const roundTrip = await buildSnapshot.execute(project.id);
    expect(roundTrip.harness.providers[0]).not.toHaveProperty('apiKey');
    expect(JSON.stringify(roundTrip)).not.toContain('value');
    expect(JSON.stringify(roundTrip.tasks.traces)).not.toContain('instructionContexts');
    expect(roundTrip.harness.agents[0]?.modelRef).toBe(roundTrip.harness.models[0]?.ref);
    expect(roundTrip.harness.models[0]?.interactionKind).toBe('choice');
    expect(roundTrip.harness.agents[0]?.defaultResponses).toEqual([
      { id: '11111111-1111-4111-8111-111111111111', label: 'Sem acesso', text: 'Não tenho acesso.' },
    ]);
    expect(roundTrip.memories).toEqual({
      entries: [],
      profile: null,
      scopeSetting: null,
    });
    expect(roundTrip.workspaces.revisionSets[0]?.revisions[0]).toEqual({
      repositoryRelativePath: '.',
      baseSha: 'base',
      headSha: 'head',
    });

    const trigger = await dataSource.getRepository(TriggerEntity).findOneByOrFail({ projectId: project.id });
    const mappings = new Map(firstMappings.map((mapping) => [mapping.harnessRef, mapping.localId]));
    expect(Object.fromEntries(firstMappings.map((mapping) => [mapping.harnessRef, mapping.entityType]))).toMatchObject({
      'step:main': 'step',
      'task:main': 'task',
      'comment:main': 'task-comment',
      'trace:main': 'trace',
      'recording:main': 'recording',
      'trigger:main': 'trigger',
      'improvement:main': 'improvement',
      'workspace-bundle:main': 'workspace-bundle',
      'workspace-lineage:main': 'workspace-lineage',
      'revision-set:main': 'revision-set',
      'promotion:main': 'promotion',
    });
    expect(trigger).toMatchObject({
      agencyId: mappings.get('agency:main'),
      agentId: mappings.get('agent:main'),
      sourceAgencyId: mappings.get('agency:source'),
      conversationId: mappings.get('conversation:main'),
      isActive: false,
    });

    await applySnapshot.execute(project.id, snapshot, {
      reviewedHarness: true,
    });
    expect((await dataSource.getRepository(TriggerEntity).findOneByOrFail({ projectId: project.id })).isActive).toBe(true);

    expect(roundTrip.tasks.items).toHaveLength(1);
  });

  it('imports a colliding project name without renaming the source and keeps the resolved name on reapply', async () => {
    const source = await dataSource.getRepository(ProjectEntity).save({
      name: 'Collision source',
      visibility: ProjectVisibility.PRIVATE,
    });
    const snapshot = comprehensiveSnapshot(source.name);
    const first = await applySnapshot.execute(project.id, snapshot);
    expect(first.name).toBe('Collision source (2)');
    const second = await applySnapshot.execute(project.id, snapshot);
    expect(second.name).toBe(first.name);
    expect((await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: source.id })).name).toBe('Collision source');
  });

  it('projects actual SQLite mutations into every populated portable collection without a restart', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lilka-continuous-projection-'));
    execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
    const harnessRoot = path.join(root, '.lilka');
    const security = new HarnessSecurityService();
    const filesystem = new HarnessFilesystemStore(new HarnessManifestParser(security), security);
    const migration = new HarnessMigrationService(filesystem, new HarnessEventJournal(filesystem, security));
    let tearingDown = false;
    const refresh = new HarnessProjectionRefreshService(
      projects,
      buildSnapshot,
      filesystem,
      { resolveForProject: () => ({ harnessRoot }) } as never,
      migration,
      dataSource,
      {
        warn: (message: string) => {
          if (tearingDown) return;
          throw new Error(message);
        },
      } as never,
    );
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const readAll = async () =>
      (
        await Promise.all(
          [...(await filesystem.listResourceFiles(harnessRoot)), ...(await filesystem.listEventFiles(harnessRoot))].map((file) =>
            filesystem.readText(harnessRoot, file),
          ),
        )
      ).join('\n');
    try {
      await dataSource.getRepository(ProjectEntity).update(project.id, {
        localFolderPath: root,
        harnessSharingEnabled: true,
        harnessAdoptionStatus: 'adopted',
      });
      const artifact = ToolArtifactV1Schema.parse({
        schemaVersion: 1,
        type: 'tool',
        ref: 'tool:continuous-qa',
        name: 'Continuous tool',
        runtimeName: 'continuous_qa',
        description: 'Initial tool',
        version: '1.0.0',
        executor: { type: 'http', url: 'https://example.invalid/qa' },
      });
      const tool = await dataSource.getRepository(ToolEntity).save({
        projectId: project.id,
        kind: 'custom',
        ref: artifact.ref,
        name: artifact.name,
        runtimeName: artifact.runtimeName,
        displayName: artifact.name,
        description: artifact.description,
        source: 'local',
        parametersSchema: artifact.inputSchema,
        executor: artifact.executor,
        permissionManifest: artifact.permissions,
        compatibility: artifact.compatibility,
        version: artifact.version,
        digest: 'a'.repeat(64),
      });
      const packArtifact = ToolPackArtifactV1Schema.parse({
        schemaVersion: 1,
        type: 'toolPack',
        ref: 'pack:continuous-qa',
        name: 'Continuous pack',
        description: 'Initial pack',
        version: '1.0.0',
        tools: [artifact],
      });
      const pack = await dataSource.getRepository(CustomToolPackEntity).save({
        projectId: project.id,
        ref: packArtifact.ref,
        name: packArtifact.name,
        description: packArtifact.description,
        version: '1.0.0',
        digest: 'b'.repeat(64),
        artifact: packArtifact,
      });
      const plugin = await dataSource.getRepository(PluginEntity).save({
        projectId: project.id,
        namespace: 'continuous-qa',
        name: 'Continuous plugin',
        format: 'codex',
        scope: 'project',
        status: 'installed',
        trusted: true,
      });
      const version = await dataSource.getRepository(PluginVersionEntity).save({
        pluginId: plugin.id,
        version: '1.0.0',
        format: 'codex',
        digest: 'c'.repeat(64),
        storagePath: '/private/local-only',
        manifestPath: '.codex-plugin/plugin.json',
      });
      await dataSource.getRepository(PluginEntity).update(plugin.id, { activeVersionId: version.id });
      const component = await dataSource.getRepository(PluginComponentEntity).save({
        pluginId: plugin.id,
        versionId: version.id,
        componentRef: 'skill:initial',
        namespace: plugin.namespace,
        kind: 'skill',
        name: 'Initial component',
        compatibility: 'supported',
      });
      await migration.migrateV4(harnessRoot, await buildSnapshot.execute(project.id), project.id);
      refresh.onApplicationBootstrap();
      await delay(100);
      const cases = [
        [AgentEntity, 'systemPrompt'],
        [AgencyEntity, 'description'],
        [StepEntity, 'name'],
        [CommandEntity, 'description'],
        [McpEntity, 'name'],
        [SkillEntity, 'name'],
        [SkillFileEntity, 'content'],
        [ProviderEntity, 'name'],
        [ModelEntity, 'name'],
        [ConversationEntity, 'title'],
        [MessageEntity, 'content'],
        [TaskEntity, 'output'],
        [TaskCommentEntity, 'body'],
        [ExecutionTraceEntity, 'status'],
        [ToolEntity, 'description'],
        [RecordingEntity, 'name'],
        [TriggerEntity, 'name'],
        [ImprovementProposalEntity, 'title'],
        [ProjectWorkspaceBundleEntity, 'status'],
        [ProjectWorkspaceLineageEntity, 'destinationBranch'],
        [ProjectWorkspaceRevisionSetEntity, 'status'],
        [ProjectWorkspaceRevisionEntity, 'headSha'],
        [ProjectWorkspacePromotionEntity, 'destinationBranch'],
      ] as const;
      for (const [entity, field] of cases) {
        const repository = dataSource.getRepository(entity as any);
        const rows = await repository.find();
        const row = rows.find((candidate: any) => !candidate.scopeType || candidate.scopeType === 'project');
        expect(row).toBeDefined();
        const marker = `QA_CONTINUOUS_${entity.name}`;
        await repository.update(row.id, { [field]: marker });
        let observed = false;
        for (let i = 0; i < 100; i++) {
          if ((await readAll()).includes(marker)) {
            observed = true;
            break;
          }
          await delay(20);
        }
        expect(observed, `Missing projection of ${dataSource.getMetadata(entity).tableName}.${field}`).toBe(true);
      }
      async function expectProjection(marker: string) {
        for (let i = 0; i < 100; i++) {
          if ((await readAll()).includes(marker)) return;
          await delay(20);
        }
        throw new Error(`Missing projection ${marker}`);
      }
      await dataSource.getRepository(CustomToolPackEntity).update(pack.id, {
        artifact: { ...packArtifact, description: 'QA_CONTINUOUS_PACK' },
      });
      await expectProjection('QA_CONTINUOUS_PACK');
      await dataSource.getRepository(PluginVersionEntity).update(version.id, { version: '1.0.1-qa-version' });
      await expectProjection('1.0.1-qa-version');
      await dataSource.getRepository(PluginComponentEntity).update(component.id, {
        componentRef: 'skill:qa-continuous-component',
      });
      await expectProjection('skill:qa-continuous-component');
      const secondVersion = await dataSource.getRepository(PluginVersionEntity).save({
        pluginId: plugin.id,
        version: '2.0.0-qa-active',
        format: 'codex',
        digest: 'd'.repeat(64),
        storagePath: '/private/local-only',
        manifestPath: '.codex-plugin/plugin.json',
      });
      await dataSource.getRepository(PluginEntity).update(plugin.id, { activeVersionId: secondVersion.id });
      await expectProjection('2.0.0-qa-active');
      await dataSource.getRepository(PluginRequirementEntity).save({
        projectId: project.id,
        requirementRef: 'plugin:qa-unresolved',
        format: 'codex',
        version: '3.0.0-qa-required',
        digest: 'e'.repeat(64),
        source: { type: 'local-import' },
        componentRefs: [],
        bindings: [],
      });
      await expectProjection('3.0.0-qa-required');
      expect(await readAll()).not.toContain('/private/local-only');
      expect(await readAll()).not.toContain('PRIVATE_USER_MEMORY_MUST_NOT_BE_SHARED');
      expect(() =>
        execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
          cwd: root,
          stdio: 'ignore',
        }),
      ).toThrow();
    } finally {
      tearingDown = true;
      await dataSource.getRepository(ProjectEntity).update(project.id, {
        localFolderPath: null,
        harnessSharingEnabled: false,
        harnessAdoptionStatus: 'absent',
      });
      await delay(100);
      refresh.onApplicationShutdown();
      await delay(300);
      await rm(root, { recursive: true, force: true });
    }
  }, 45_000);

  it('rolls back every aggregate when the final project update fails', async () => {
    // A prior projection test intentionally mutates snapshot refs directly and can
    // leave its managed directory without a matching ref row. Isolate this rollback
    // assertion from that filesystem fixture before exercising the transaction.
    await moduleRef.get(SkillFilesystemContract).removeSkillDirectory(skillStorageKey({ name: 'Fixture skill', originProjectId: project.id }));
    const beforeCounts = await counts();
    const beforeProject = await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id });
    projects.failAtFinalUpdate = true;

    await expect(applySnapshot.execute(project.id, comprehensiveSnapshot('Must roll back'))).rejects.toThrow('injected failure after complete snapshot apply');
    projects.failAtFinalUpdate = false;

    expect(await counts()).toEqual(beforeCounts);
    expect(await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id })).toEqual(beforeProject);
  });
  it('binds portable ACP refs atomically, preserves them on reexport and rolls back a failed first import', async () => {
    const target = await dataSource.getRepository(ProjectEntity).save({ name: 'ACP destination', visibility: ProjectVisibility.PRIVATE });
    const local = await dataSource.getRepository(AcpProviderEntity).save({
      name: 'Configured destination ACP',
      command: 'local-command',
      envData: { SECRET: 'local-private-value' },
    });
    const sourceId = '00000000-0000-4000-8000-000000000083';
    const ref = `acp-provider:${sourceId}`;
    const input: any = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    input.meta.name = 'ACP portable';
    input.meta.linkedAgentRefs = ['agent:acp-portable'];
    input.harness.acpProviders = [{ ref, name: 'Portable ACP requirement' }];
    input.harness.agents = [
      {
        ref: 'agent:acp-portable',
        name: 'Portable ACP',
        description: 'ACP import',
        type: 'acp',
        executionSequence: [{ type: 'acp', id: local.id, ref }],
        toolPermissionRefs: [],
        skillRefs: [],
        mcpRefs: [],
      },
    ];
    const before = await counts();
    await expect(applySnapshot.execute(target.id, input)).rejects.toThrow(/Portable ACP requirement/);
    expect(await counts()).toEqual(before);
    projects.failAtFinalUpdate = true;
    try {
      await expect(
        applySnapshot.execute(target.id, input, {
          acpBindings: { [ref]: local.id },
        }),
      ).rejects.toThrow('injected failure after complete snapshot apply');
    } finally {
      projects.failAtFinalUpdate = false;
    }
    expect(await counts()).toEqual(before);
    await applySnapshot.execute(target.id, input, {
      acpBindings: { [ref]: local.id },
    });
    const imported = await dataSource.getRepository(AgentEntity).findOneByOrFail({ scopeProjectId: target.id });
    expect(imported.executionSequence).toEqual([{ type: 'acp', id: local.id }]);
    const first = await counts();
    await applySnapshot.execute(target.id, input);
    expect(await counts()).toEqual(first);
    const exported = await buildSnapshot.execute(target.id);
    expect(exported.harness.acpProviders).toEqual([{ ref, name: local.name }]);
    expect(exported.harness.agents[0]!.executionSequence?.[0]?.ref).toBe(ref);
    expect(JSON.stringify(exported)).not.toContain('local-private-value');
    expect(JSON.stringify(exported)).not.toContain('local-command');
    const bindings = await applySnapshot.describeAcpBindings(target.id, [{ ref, name: 'Portable' }]);
    expect(bindings[0]?.localId).toBe(local.id);
  });

  it('exports persisted agency version history through ProjectsModule and imports every revision', async () => {
    const source = await dataSource.getRepository(ProjectEntity).save({ name: 'Version source', visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(source.id, comprehensiveSnapshot('Version source'));
    const sourceMapping = await dataSource.getRepository(ProjectSyncMappingEntity).findOneByOrFail({
      projectId: source.id,
      entityType: 'agency',
      harnessRef: 'agency:main',
    });
    const versions = dataSource.getRepository(AgencyVersionEntity);
    await versions.update({ agencyId: sourceMapping.localId }, { isCurrent: false });
    await versions.save({
      agencyId: sourceMapping.localId,
      version: 1,
      snapshotJson: { name: 'Version one', steps: [] } as never,
      isCurrent: true,
    });
    const exported = await buildSnapshot.execute(source.id);
    const history = exported.harness.agencies.find((agency) => agency.ref === 'agency:main')!.versions;
    expect(history.map((version) => version.version).sort()).toEqual([0, 1]);
    expect(history.find((version) => version.isCurrent)?.version).toBe(1);

    const target = await dataSource.getRepository(ProjectEntity).save({ name: 'Version target', visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(target.id, exported);
    const targetMapping = await dataSource.getRepository(ProjectSyncMappingEntity).findOneByOrFail({
      projectId: target.id,
      entityType: 'agency',
      harnessRef: 'agency:main',
    });
    expect(targetMapping.localId).not.toBe(sourceMapping.localId);
    const imported = await versions.find({
      where: { agencyId: targetMapping.localId },
      order: { version: 'ASC' },
    });
    expect(imported.map((version) => version.version)).toEqual([0, 1]);
    expect(imported.find((version) => version.isCurrent)?.version).toBe(1);
    await applySnapshot.execute(target.id, exported);
    expect(
      (
        await versions.find({
          where: { agencyId: targetMapping.localId },
          order: { version: 'ASC' },
        })
      ).map((version) => version.id),
    ).toEqual(imported.map((version) => version.id));
  });

  it('rebinds agency version configuration before selecting it in another project', async () => {
    const source = await dataSource.getRepository(ProjectEntity).save({
      name: 'Selectable version source',
      visibility: ProjectVisibility.PRIVATE,
    });
    const input = comprehensiveSnapshot('Selectable version source');
    input.harness.agencies.forEach((agency) => {
      agency.versions = [];
    });
    await applySnapshot.execute(source.id, input);
    const mappings = dataSource.getRepository(ProjectSyncMappingEntity);
    const origin = await mappings.findOneByOrFail({
      projectId: source.id,
      entityType: 'agency',
      harnessRef: 'agency:main',
    });
    const exported = await buildSnapshot.execute(source.id);
    const portableVersion = exported.harness.agencies.find((agency) => agency.ref === 'agency:main')!.versions[0]!;
    expect(portableVersion.snapshotJson.entryStepRef).toBe(input.harness.agencies[0]!.entryStepRef);
    expect(portableVersion.snapshotJson).not.toHaveProperty('entryStepId');
    expect(portableVersion.snapshotJson).not.toHaveProperty('projectId');
    const target = await dataSource.getRepository(ProjectEntity).save({
      name: 'Selectable version target',
      visibility: ProjectVisibility.PRIVATE,
    });
    await applySnapshot.execute(target.id, exported);
    const imported = await mappings.findOneByOrFail({
      projectId: target.id,
      entityType: 'agency',
      harnessRef: 'agency:main',
    });
    const expectedStep = await mappings.findOneByOrFail({
      projectId: target.id,
      entityType: 'step',
      harnessRef: input.harness.agencies[0]!.entryStepRef!,
    });
    const version = await dataSource.getRepository(AgencyVersionEntity).findOneByOrFail({ agencyId: imported.localId, version: 0 });
    await moduleRef.get(AgencyVersionRepository).markVersionAsCurrent(imported.localId as never, version.id);
    const selected = await dataSource.getRepository(AgencyEntity).findOneByOrFail({ id: imported.localId });
    expect(selected.entryStepId).toBe(expectedStep.localId);
    expect(selected.projectId).toBe(target.id);
    expect(selected.id).not.toBe(origin.localId);
  });

  it('rejects historical foreign step references before writing any imported data', async () => {
    const target = await dataSource.getRepository(ProjectEntity).save({
      name: 'History untouched',
      visibility: ProjectVisibility.PRIVATE,
    });
    const input = comprehensiveSnapshot('History should not apply');
    input.harness.agencies[0]!.versions = [
      {
        version: 1,
        isCurrent: true,
        snapshotJson: {
          name: 'Foreign version',
          entryStepRef: 'step:not-in-this-agency',
        },
      },
    ];
    await expect(applySnapshot.execute(target.id, input)).rejects.toThrow('Snapshot agency version entry ref');
    expect((await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: target.id })).name).toBe('History untouched');
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).countBy({ projectId: target.id })).toBe(0);
    input.harness.agencies[0]!.versions[0]!.snapshotJson = {
      name: 'Legacy foreign version',
      entryStepId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    };
    await expect(applySnapshot.execute(target.id, input)).rejects.toThrow('Snapshot agency version entry ref');
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).countBy({ projectId: target.id })).toBe(0);
  });

  it('keeps imported portable references consistent when exporting every collection again', async () => {
    const owner = await dataSource.getRepository(ProjectEntity).save({
      name: 'Stable reference source',
      visibility: ProjectVisibility.PRIVATE,
    });
    await applySnapshot.execute(owner.id, comprehensiveSnapshot('Stable reference source'));
    const exported = await buildSnapshot.execute(owner.id);
    expect(exported.tasks.traces[0].conversationRef).toBe(exported.conversations.items[0].ref);
    expect(exported.triggers[0].conversationRef).toBe(exported.conversations.items[0].ref);
    expect(exported.tasks.items[0].ref).toBe('task:main');
    expect(exported.tasks.traces[0].ref).toBe('trace:main');
    expect(exported.tasks.comments[0].ref).toBe('comment:main');
    expect(exported.recordings[0].ref).toBe('recording:main');
    expect(exported.triggers[0].ref).toBe('trigger:main');
    expect(exported.improvements[0].ref).toBe('improvement:main');
    expect(exported.harness.mcps[0].ref).toBe('mcp:main');
    expect(exported.harness.skills[0].ref).toBe('skill:main');
    const agency = exported.harness.agencies.find((item) => item.ref === 'agency:main')!;
    expect(agency.steps.find((step) => step.name === 'Execute')?.ref).toBe('step:main');
    expect(agency.steps.find((step) => step.stepKind === 'final')?.ref).toBe('step:final');
    expect(exported.conversations.items[0].messages[0].ref).toBe('message:main');
  });

  it('preserves imported message IDs and local conversation additions on reapply', async () => {
    const owner = await dataSource.getRepository(ProjectEntity).save({
      name: 'Message reapply source',
      visibility: ProjectVisibility.PRIVATE,
    });
    const snapshot = comprehensiveSnapshot('Message reapply source');
    await applySnapshot.execute(owner.id, snapshot);
    const mapping = await dataSource.getRepository(ProjectSyncMappingEntity).findOneByOrFail({
      projectId: owner.id,
      entityType: 'conversation',
      harnessRef: 'conversation:main',
    });
    const repository = dataSource.getRepository(MessageEntity);
    const imported = await repository.findOneByOrFail({
      conversationId: mapping.localId,
    });
    const local = await repository.save({
      conversationId: mapping.localId,
      role: MessageRole.ASSISTANT,
      content: 'Private local conversation addition',
    });
    await applySnapshot.execute(owner.id, snapshot);
    const after = await repository.find({
      where: { conversationId: mapping.localId },
    });
    expect(after.map((message) => message.id).sort()).toEqual([imported.id, local.id].sort());
    expect(after.find((message) => message.id === local.id)?.content).toBe('Private local conversation addition');
    snapshot.conversations.items[0].messages[0].content = 'Updated shared content';
    await applySnapshot.execute(owner.id, snapshot);
    expect((await repository.findOneByOrFail({ id: imported.id })).content).toBe('Updated shared content');
    expect((await repository.findOneByOrFail({ id: local.id })).content).toBe('Private local conversation addition');
  });

  it('adopts an unambiguous legacy message without deleting unrelated local messages', async () => {
    const owner = await dataSource.getRepository(ProjectEntity).save({
      name: 'Legacy message source',
      visibility: ProjectVisibility.PRIVATE,
    });
    const snapshot = comprehensiveSnapshot('Legacy message source');
    await applySnapshot.execute(owner.id, snapshot);
    const mappings = dataSource.getRepository(ProjectSyncMappingEntity);
    const conversation = await mappings.findOneByOrFail({
      projectId: owner.id,
      entityType: 'conversation',
      harnessRef: 'conversation:main',
    });
    const messages = dataSource.getRepository(MessageEntity);
    const imported = await messages.findOneByOrFail({
      conversationId: conversation.localId,
    });
    await mappings.delete({ projectId: owner.id, entityType: 'message' });
    const local = await messages.save({
      conversationId: conversation.localId,
      role: MessageRole.ASSISTANT,
      content: 'Preserved legacy local addition',
    });
    snapshot.conversations.items[0].messages[0].content = 'Legacy source edit';
    await applySnapshot.execute(owner.id, snapshot);
    expect((await messages.findOneByOrFail({ id: imported.id })).content).toBe('Legacy source edit');
    expect((await messages.findOneByOrFail({ id: local.id })).content).toBe('Preserved legacy local addition');
    expect(
      (
        await mappings.findOneByOrFail({
          projectId: owner.id,
          entityType: 'message',
          harnessRef: 'message:main',
        })
      ).localId,
    ).toBe(imported.id);
  });

  it('rejects message refs that alias another resource before changing the project', async () => {
    const owner = await dataSource.getRepository(ProjectEntity).save({
      name: 'Reserved message ref',
      visibility: ProjectVisibility.PRIVATE,
    });
    const snapshot = comprehensiveSnapshot('Aliased message ref');
    snapshot.conversations.items[0].messages[0].ref = 'agent:main';
    await expect(applySnapshot.execute(owner.id, snapshot)).rejects.toThrow('message ref');
    expect((await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: owner.id })).name).toBe('Reserved message ref');
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).countBy({ projectId: owner.id })).toBe(0);
  });

  it('exports real Project Hooks through the primary v13 snapshot flow without local IDs', async () => {
    const { snapshot } = await portableRoundTrip();
    expect(snapshot.schemaVersion).toBe(13);
    expect(snapshot.harness.hooks).toHaveLength(1);
    expect(JSON.stringify(snapshot.harness.hooks)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i);
  });

  it('exports an explicitly referenced global compression agent and imports a project-owned copy', async () => {
    const source = await dataSource
      .getRepository(ProjectEntity)
      .save({ name: `Global compressor source ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const ioProfile = {
      version: 1,
      inputSchema: {
        type: 'object',
        properties: { sourceText: { type: 'string', minLength: 1 } },
        required: ['sourceText'],
        additionalProperties: false,
      },
      outputContract: { id: 'context-compression', version: 1 },
      response: {
        source: { kind: 'assistant.content' as const },
        decode: 'json' as const,
        data: { op: 'path' as const, path: '/' },
      },
    };
    const compressor = await dataSource.getRepository(AgentEntity).save({
      name: `Portable Compressor ${randomUUID()}`,
      type: AgentType.SYSTEM,
      scopeProjectId: null,
      systemPrompt: 'Preserve verified evidence and pending requests.',
      ioProfile,
      toolCallPermissions: [],
    });
    const definition = await dataSource
      .getRepository(HookDefinitionEntity)
      .save({ ownerType: 'project', ownerId: source.id, event: 'context_limit_reached', resolution: 'compose', enabled: true, order: 100, revision: 1 });
    const actionId = randomUUID();
    await dataSource.getRepository(HookActionEntity).save({
      id: actionId,
      hookDefinitionId: definition.id,
      kind: 'agent',
      enabled: true,
      order: 0,
      revision: 1,
      config: {
        id: actionId,
        kind: 'agent',
        enabled: true,
        order: 0,
        condition: null,
        agent: { type: 'agent', id: compressor.id },
        engineSource: 'conversation',
        inputTemplate: 'Produce only the handoff summary.',
        memoryScope: 'none',
        timeoutMs: 120000,
      },
      failurePolicy: { kind: 'stop' },
    });
    const snapshot = await buildSnapshot.execute(source.id);
    const serialized = snapshot.harness.agents.find((agent) => agent.name === compressor.name)!;
    expect(serialized.systemPrompt).toBe(compressor.systemPrompt);
    expect(serialized.ioProfile).toEqual(ioProfile);
    expect(snapshot.harness.hooks?.[0].actions[0]).toMatchObject({
      reference: { type: 'agent', ref: serialized.ref },
      config: { engineSource: 'conversation', inputTemplate: 'Produce only the handoff summary.' },
    });
    const target = await dataSource
      .getRepository(ProjectEntity)
      .save({ name: `Global compressor target ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(target.id, snapshot);
    const imported = await dataSource.getRepository(AgentEntity).findOneByOrFail({ scopeProjectId: target.id });
    expect(imported.id).not.toBe(compressor.id);
    expect(imported.systemPrompt).toBe(compressor.systemPrompt);
    expect(imported.ioProfile).toEqual(ioProfile);
    const hook = await dataSource
      .getRepository(HookDefinitionEntity)
      .findOneByOrFail({ ownerType: 'project', ownerId: target.id, event: 'context_limit_reached' });
    const action = await dataSource.getRepository(HookActionEntity).findOneByOrFail({ hookDefinitionId: hook.id });
    expect(action.config).toMatchObject({ agent: { id: imported.id }, engineSource: 'conversation' });
    await dataSource.getRepository(AgentEntity).update(compressor.id, { scopeProjectId: target.id });
    await expect(buildSnapshot.execute(source.id)).rejects.toThrow('outside the exported project scope');
  });

  it('round-trips specialized agents with ioProfile, shared logical requirements, and compression hook engineSource across new, reused, and second-user projects without leaking canary secrets', async () => {
    const projectRepo = dataSource.getRepository(ProjectEntity);
    const providerRepo = dataSource.getRepository(ProviderEntity);
    const modelRepo = dataSource.getRepository(ModelEntity);
    const agentRepo = dataSource.getRepository(AgentEntity);
    const toolRepo = dataSource.getRepository(ToolEntity);
    const permRepo = dataSource.getRepository(ToolCallPermissionEntity);
    const hookRepo = dataSource.getRepository(HookDefinitionEntity);
    const actionRepo = dataSource.getRepository(HookActionEntity);

    const source = await projectRepo.save({ name: `Specialized source ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    let httpTool = await toolRepo.findOneBy({ name: 'http_request', kind: 'builtin' });
    if (!httpTool) {
      httpTool = await toolRepo.save(
        toolRepo.create({
          name: 'http_request',
          description: 'Execute HTTP requests',
          source: 'system',
          kind: 'builtin',
          parametersSchema: { type: 'object', properties: {} },
        }),
      );
    }

    const provider = await providerRepo.save(
      providerRepo.create({
        name: `specialized-openai-${randomUUID()}`,
        baseUrl: 'https://user:canary-url-pass@api.example.invalid/v1?api_key=canary-query-key',
        apiKey: 'sk-canaryprovidersecret1234567890',
        credentials: [{ id: randomUUID(), name: 'Compressor Slot', apiKey: 'sk-canaryslotsecret1234567890' }],
      }),
    );
    const sharedModel = await modelRepo.save(
      modelRepo.create({
        provider,
        name: 'gpt-4o-mini-specialized',
        supportsTools: true,
        supportsStreaming: true,
      }),
    );

    const toolBackedIoProfile = {
      version: 1,
      inputSchema: {
        type: 'object',
        properties: { sourceText: { type: 'string', minLength: 1 } },
        required: ['sourceText'],
        additionalProperties: false,
      },
      outputContract: { id: 'context-compression', version: 1 },
      response: {
        source: { kind: 'tool.result' as const, toolRef: httpTool.id, match: 'same-run' as const, ambiguity: 'reject' as const },
        decode: 'json' as const,
        data: { op: 'path' as const, path: '/summary' },
      },
      integrationRequirements: [
        { kind: 'tool' as const, ref: httpTool.id, description: 'Bound HTTP compression endpoint' },
        { kind: 'model' as const, ref: sharedModel.id, description: 'Shared orchestrator model' },
      ],
    };

    const envelopeIoProfile = {
      version: 1,
      outputContract: { id: 'context-compression', version: 1 },
      response: {
        source: { kind: 'assistant.content' as const },
        decode: 'json' as const,
        data: { op: 'path' as const, path: '/' },
      },
      integrationRequirements: [{ kind: 'model' as const, ref: sharedModel.id, description: 'Shared orchestrator model' }],
    };

    const primaryCompressor = await agentRepo.save(
      agentRepo.create({
        name: `HTTP Compressor ${randomUUID()}`,
        type: AgentType.INTERNAL,
        scopeProjectId: source.id,
        systemPrompt: 'Compress via bound HTTP tool.',
        model: sharedModel,
        executionSequence: [{ type: 'model', id: sharedModel.id, credentialId: provider.credentials![0].id as any }],
        ioProfile: toolBackedIoProfile,
      }),
    );
    await permRepo.save(permRepo.create({ agentId: primaryCompressor.id, kind: 'tool' as never, toolId: httpTool.id }));

    const secondaryCompressor = await agentRepo.save(
      agentRepo.create({
        name: `Envelope Compressor ${randomUUID()}`,
        type: AgentType.INTERNAL,
        scopeProjectId: source.id,
        systemPrompt: 'Compress via v1 JSON envelope.',
        model: sharedModel,
        executionSequence: [{ type: 'model', id: sharedModel.id, credentialId: provider.credentials![0].id as any }],
        ioProfile: envelopeIoProfile,
      }),
    );

    await projectRepo.update(source.id, { linkedAgentIds: [primaryCompressor.id, secondaryCompressor.id] });

    const hookDef = await hookRepo.save({
      ownerType: 'project',
      ownerId: source.id,
      event: 'context_limit_reached',
      resolution: 'compose',
      enabled: true,
      order: 100,
      revision: 1,
    });
    const hookActionId = randomUUID();
    await actionRepo.save({
      id: hookActionId,
      hookDefinitionId: hookDef.id,
      kind: 'agent',
      enabled: true,
      order: 0,
      revision: 1,
      config: {
        id: hookActionId,
        kind: 'agent',
        enabled: true,
        order: 0,
        condition: null,
        agent: { type: 'agent', id: primaryCompressor.id },
        engineSource: 'conversation',
        inputTemplate: 'Compress context safely.',
        memoryScope: 'none',
        timeoutMs: 120000,
      },
      failurePolicy: { kind: 'stop' },
    });

    const snapshot = await buildSnapshot.execute(source.id);
    const wire = JSON.stringify(snapshot);
    for (const canary of ['canary-url-pass', 'canary-query-key', 'sk-canaryprovidersecret1234567890', 'sk-canaryslotsecret1234567890']) {
      expect(wire).not.toContain(canary);
    }

    const exportedPrimary = snapshot.harness.agents.find((a) => a.name === primaryCompressor.name)!;
    const exportedSecondary = snapshot.harness.agents.find((a) => a.name === secondaryCompressor.name)!;
    expect(exportedPrimary.ioProfile?.response?.source.toolRef).toBe('tool:builtin/http_request');
    expect(exportedPrimary.ioProfile?.integrationRequirements).toEqual([
      { kind: 'tool', ref: 'tool:builtin/http_request', description: 'Bound HTTP compression endpoint' },
      { kind: 'model', ref: exportedPrimary.modelRef!, description: 'Shared orchestrator model' },
    ]);
    expect(exportedSecondary.ioProfile?.integrationRequirements).toEqual([
      { kind: 'model', ref: exportedPrimary.modelRef!, description: 'Shared orchestrator model' },
    ]);

    // 1. Apply to a brand new project
    const newProject = await projectRepo.save({ name: `Specialized new target ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(newProject.id, snapshot);

    const importedAgentsNew = await agentRepo.find({ where: { scopeProjectId: newProject.id }, relations: ['model', 'model.provider'] });
    expect(importedAgentsNew).toHaveLength(2);
    const importedPrimary = importedAgentsNew.find((a) => a.name === primaryCompressor.name)!;
    const importedSecondary = importedAgentsNew.find((a) => a.name === secondaryCompressor.name)!;
    expect(importedPrimary.id).not.toBe(primaryCompressor.id);
    expect(importedPrimary.model?.id).toBe(importedSecondary.model?.id);
    expect(importedPrimary.ioProfile?.outputContract).toEqual({ id: 'context-compression', version: 1 });
    expect(importedSecondary.ioProfile?.outputContract).toEqual({ id: 'context-compression', version: 1 });

    const importedHook = await hookRepo.findOneByOrFail({ ownerType: 'project', ownerId: newProject.id, event: 'context_limit_reached' });
    const importedAction = await actionRepo.findOneByOrFail({ hookDefinitionId: importedHook.id });
    expect(importedAction.config).toMatchObject({
      agent: { id: importedPrimary.id },
      engineSource: 'conversation',
      inputTemplate: 'Compress context safely.',
    });

    // 2. Re-apply to the reused project with updated engineSource and ioProfile (idempotent in-place update)
    const updatedSnapshot = structuredClone(snapshot);
    updatedSnapshot.harness.hooks![0].actions[0].config.engineSource = 'agent';
    await applySnapshot.execute(newProject.id, updatedSnapshot);
    expect(await agentRepo.countBy({ scopeProjectId: newProject.id })).toBe(2);
    expect(await hookRepo.countBy({ ownerType: 'project', ownerId: newProject.id })).toBe(1);
    const updatedAction = await actionRepo.findOneByOrFail({ hookDefinitionId: importedHook.id });
    expect(updatedAction.config).toMatchObject({
      agent: { id: importedPrimary.id },
      engineSource: 'agent',
    });

    // 3. Apply to another user's clean project and verify bindings require local credential association
    const otherUserProject = await projectRepo.save({ name: `Specialized other user ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(otherUserProject.id, snapshot);
    const otherUserAgents = await agentRepo.find({ where: { scopeProjectId: otherUserProject.id }, relations: ['model', 'model.provider'] });
    expect(otherUserAgents).toHaveLength(2);
    const otherUserProvider = otherUserAgents[0].model!.provider;
    expect(otherUserProvider.configurationRequired).toBe(true);
    expect(otherUserProvider.apiKey ?? '').toBe('');
    expect(otherUserProvider.credentials?.every((c) => c.apiKey === '')).toBe(true);

    // 4. Incompatible snapshot fails without partial activation
    const incompatibleTarget = await projectRepo.save({ name: `Incompatible target ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const brokenSnapshot = structuredClone(snapshot);
    brokenSnapshot.harness.agents[0].ioProfile = {
      ...brokenSnapshot.harness.agents[0].ioProfile!,
      response: {
        source: { kind: 'tool.result', toolRef: 'tool:builtin/missing_tool', match: 'same-run', ambiguity: 'reject' },
        decode: 'json',
        data: { op: 'path', path: '/summary' },
      },
    };
    await expect(applySnapshot.execute(incompatibleTarget.id, brokenSnapshot)).rejects.toThrow('ioProfile tool ref is missing');
    expect(await agentRepo.countBy({ scopeProjectId: incompatibleTarget.id })).toBe(0);
    expect(await hookRepo.countBy({ ownerType: 'project', ownerId: incompatibleTarget.id })).toBe(0);
  });

  it('imports real Project Hooks into a second installation project', async () => {
    const { target } = await portableRoundTrip();
    expect(await dataSource.getRepository(HookDefinitionEntity).countBy({ ownerType: 'project', ownerId: target.id })).toBe(1);
    expect(await dataSource.getRepository(HookActionEntity).count()).toBeGreaterThan(0);
  });

  it('keeps AGENTS and compression Project Actions enabled after a second-install round trip', async () => {
    const source = await dataSource.getRepository(ProjectEntity).save({ name: `Hook defaults ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const definitions = dataSource.getRepository(HookDefinitionEntity);
    const actions = dataSource.getRepository(HookActionEntity);
    for (const [order, kind, reference] of [
      [0, 'retrieval', 'agents-md'],
      [1, 'transform', 'compression'],
    ] as const) {
      const definition = await definitions.save(
        definitions.create({
          ownerType: 'project',
          ownerId: source.id,
          event: 'user_message_before',
          resolution: 'compose',
          enabled: true,
          order,
          condition: null,
          revision: 1,
          migrationSource: null,
        }),
      );
      const id = randomUUID();
      await actions.save(
        actions.create({
          id,
          hookDefinitionId: definition.id,
          kind,
          enabled: true,
          order: 0,
          condition: null,
          revision: 1,
          failurePolicy: { kind: 'continue' },
          config:
            kind === 'retrieval'
              ? { id, kind, enabled: true, order: 0, condition: null, source: { type: 'retrieval', id: reference }, queryTemplate: '{{prompt}}', limit: 8 }
              : {
                  id,
                  kind,
                  enabled: true,
                  order: 0,
                  condition: null,
                  transform: { type: 'transform', id: reference },
                  config: { systemPrompt: 'Keep decisions.' },
                },
        }),
      );
    }
    const snapshot = await buildSnapshot.execute(source.id);
    expect(snapshot.harness.hooks?.map((hook) => hook.actions[0].reference?.ref)).toEqual(['retrieval:agents-md', 'transform:compression']);
    expect('behaviors' in snapshot.harness).toBe(false);
    const target = await dataSource.getRepository(ProjectEntity).save({ name: `Hook target ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await applySnapshot.execute(target.id, snapshot);
    const imported = await definitions.find({ where: { ownerType: 'project', ownerId: target.id }, relations: { actions: true }, order: { order: 'ASC' } });
    expect(imported.map((hook) => hook.actions[0].enabled)).toEqual([true, true]);
    expect(
      imported.map((hook) => (hook.actions[0].config.kind === 'retrieval' ? hook.actions[0].config.source.id : hook.actions[0].config.transform.id)),
    ).toEqual(['agents-md', 'compression']);
    expect((imported[1].actions[0].config as { config?: { systemPrompt?: string } }).config?.systemPrompt).toBe('Keep decisions.');
  });

  it('preserves disabled Hook state in the real repository', async () => {
    const { target } = await portableRoundTrip({ enabled: false });
    expect((await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ ownerType: 'project', ownerId: target.id })).enabled).toBe(false);
  });

  it('disables an unavailable binding and persists an explicit diagnostic', async () => {
    const { target } = await portableRoundTrip({ reference: 'retrieval:missing' });
    const definition = await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ ownerType: 'project', ownerId: target.id });
    expect((await dataSource.getRepository(HookActionEntity).findOneByOrFail({ hookDefinitionId: definition.id })).enabled).toBe(false);
    expect(await dataSource.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ ownerId: target.id })).toMatchObject({
      code: 'HOOK_REFERENCE_UNAVAILABLE',
    });
  });

  it('preserves customized configuration, condition, order, and failure policy', async () => {
    const { target } = await portableRoundTrip({ limit: 37 });
    const definition = await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ ownerType: 'project', ownerId: target.id });
    const action = await dataSource.getRepository(HookActionEntity).findOneByOrFail({ hookDefinitionId: definition.id });
    expect(definition).toMatchObject({ order: 4, condition: { op: 'eq', value: 'message' } });
    expect(action.config).toMatchObject({ limit: 37, queryTemplate: '{{prompt}}' });
  });

  it('remaps fallback Actions to recipient-local IDs', async () => {
    const { target } = await portableRoundTrip({ fallback: true });
    const definition = await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ ownerType: 'project', ownerId: target.id });
    const actions = await dataSource.getRepository(HookActionEntity).find({ where: { hookDefinitionId: definition.id }, order: { order: 'ASC' } });
    expect(actions[0].failurePolicy).toEqual({ kind: 'fallback', actionId: actions[1].id });
  });

  it('is idempotent when the same Hook snapshot is imported twice', async () => {
    const { target, snapshot } = await portableRoundTrip();
    await applySnapshot.execute(target.id, snapshot);
    expect(await dataSource.getRepository(HookDefinitionEntity).countBy({ ownerType: 'project', ownerId: target.id })).toBe(1);
  });

  it('replaces an imported customization without duplicating its portable Hook', async () => {
    const { target, snapshot } = await portableRoundTrip();
    snapshot.harness.hooks![0].enabled = false;
    snapshot.harness.hooks![0].actions[0].config.limit = 23;
    await applySnapshot.execute(target.id, snapshot);
    const definitions = await dataSource.getRepository(HookDefinitionEntity).find({ where: { ownerType: 'project', ownerId: target.id } });
    expect(definitions).toHaveLength(1);
    expect(definitions[0].enabled).toBe(false);
  });

  it('migrates an old project flag through the primary apply flow', async () => {
    const target = await dataSource.getRepository(ProjectEntity).save({ name: `Legacy hook ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as any;
    legacy.schemaVersion = 11;
    legacy.meta.useRtk = true;
    delete legacy.harness.hooks;
    await applySnapshot.execute(target.id, legacy);
    const definitions = await dataSource.getRepository(HookDefinitionEntity).find({ where: { ownerType: 'project', ownerId: target.id } });
    expect(definitions.some((item) => item.event === 'tool_calling_after')).toBe(true);
  });

  it('records an explicit diagnostic for a legacy Behavior package that cannot become a Hook', async () => {
    const target = await dataSource.getRepository(ProjectEntity).save({ name: `Legacy behavior ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as any;
    legacy.schemaVersion = 12;
    legacy.harness.behaviors = [{ key: 'custom-policy' }];
    await applySnapshot.execute(target.id, legacy);
    const diagnostics = await dataSource
      .getRepository(HookMigrationDiagnosticEntity)
      .find({ where: { sourceKind: 'portable-legacy-behavior', ownerId: target.id } });
    expect(diagnostics.map((item) => [item.sourceId, item.code])).toEqual([['custom-policy', 'HOOK_LEGACY_BEHAVIOR_UNSUPPORTED']]);
  });

  it('disables imported legacy decision gates with a persisted diagnostic after the one-time migration', async () => {
    const { target, snapshot } = await portableRoundTrip();
    const condition = { op: 'all', conditions: [{ op: 'gte', path: 'conversation.userMessageCount', value: 2 }, { op: 'gte', path: 'decision.run.probability', value: 0.7 }] };
    snapshot.harness.hooks![0].condition = condition;
    await applySnapshot.execute(target.id, snapshot);
    const definition = await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ ownerType: 'project', ownerId: target.id });
    expect(definition).toMatchObject({ enabled: false, condition });
    expect(await dataSource.getRepository(HookMigrationDiagnosticEntity).find({ where: { ownerId: target.id } })).toContainEqual(expect.objectContaining({
      sourceKind: 'portable-project-hook', code: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED',
    }));
    await applySnapshot.execute(target.id, snapshot);
    expect(await dataSource.getRepository(HookDefinitionEntity).countBy({ ownerType: 'project', ownerId: target.id })).toBe(1);
  });

  it('rolls Hook repository writes back when the final snapshot update fails', async () => {
    const source = await dataSource.getRepository(ProjectEntity).save({ name: `Rollback source ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    await seedPortableHook(source.id);
    const snapshot = await buildSnapshot.execute(source.id);
    const target = await dataSource.getRepository(ProjectEntity).save({ name: `Rollback target ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    projects.failAtFinalUpdate = true;
    try {
      await expect(applySnapshot.execute(target.id, snapshot)).rejects.toThrow('injected failure');
    } finally {
      projects.failAtFinalUpdate = false;
    }
    expect(await dataSource.getRepository(HookDefinitionEntity).countBy({ ownerType: 'project', ownerId: target.id })).toBe(0);
  });

  it('round trips custom routes and named key slots without secrets, cross-account reuse or repeat-import churn', async () => {
    const projectRepo = dataSource.getRepository(ProjectEntity);
    const providerRepo = dataSource.getRepository(ProviderEntity);
    const modelRepo = dataSource.getRepository(ModelEntity);
    const agentRepo = dataSource.getRepository(AgentEntity);
    const acpRepo = dataSource.getRepository(AcpProviderEntity);
    const source = await projectRepo.save({ name: `Routing source ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const destination = await projectRepo.save({ name: `Routing destination ${randomUUID()}`, visibility: ProjectVisibility.PRIVATE });
    const provider = await providerRepo.save(providerRepo.create({ name: 'openai', baseUrl: 'https://synthetic.invalid/v1', apiKey: 'source-primary-private', credentials: [
      { id: randomUUID(), name: 'Usage Y', apiKey: 'source-y-private' },
      { id: randomUUID(), name: 'Usage Z', apiKey: 'source-z-private' },
    ] }));
    const unrelated = await providerRepo.save(providerRepo.create({ name: 'openai', baseUrl: provider.baseUrl, apiKey: 'unrelated-local-private', credentials: [
      { id: randomUUID(), name: 'Usage Y', apiKey: 'unrelated-y-private' },
    ] }));
    const concrete = await modelRepo.save(modelRepo.create({ provider, name: 'synthetic-routing-model' }));
    const customProvider = await providerRepo.save(providerRepo.create({ name: 'custom-models', baseUrl: '' }));
    const sourceAcp = await acpRepo.save(acpRepo.create({ name: 'Source routing ACP', registryId: 'cursor', command: 'source-private-command', envData: { PRIVATE: 'source-acp-private' } }));
    const destinationAcp = await acpRepo.save(acpRepo.create({ name: 'Destination routing ACP', registryId: 'cursor', command: 'local-command', envData: { PRIVATE: 'destination-acp-private' } }));
    const route = await modelRepo.save(modelRepo.create({ provider: customProvider, name: `Custom route ${randomUUID()}`, executionSequence: [
      { type: 'model', id: concrete.id, credentialId: provider.credentials![0].id as any },
      { type: 'model', id: concrete.id, credentialId: provider.credentials![1].id as any },
      { type: 'acp', id: sourceAcp.id },
    ] }));
    const routeAgent = await agentRepo.save(agentRepo.create({ name: 'Route agent', scopeProjectId: source.id, model: route, executionSequence: [{ type: 'model', id: route.id }] }));
    const directAgent = await agentRepo.save(agentRepo.create({ name: 'Direct route agent', scopeProjectId: source.id, model: concrete, executionSequence: [{ type: 'model', id: concrete.id, credentialId: provider.credentials![1].id as any }] }));
    await projectRepo.update(source.id, { linkedAgentIds: [routeAgent.id, directAgent.id] });
    const exported = await buildSnapshot.execute(source.id);
    expect(exported.harness.models.some((model) => model.name === concrete.name)).toBe(true);
    const wire = JSON.stringify(exported);
    for (const secret of ['source-primary-private', 'source-y-private', 'source-z-private', 'source-acp-private', 'source-private-command', 'unrelated-local-private']) expect(wire).not.toContain(secret);
    const acpRef = exported.harness.acpProviders!.find((acp) => acp.name === sourceAcp.name)!.ref;
    const applyOptions = { acpBindings: { [acpRef]: destinationAcp.id } };
    await applySnapshot.execute(destination.id, exported, applyOptions);
    const importedAgents = await agentRepo.find({ where: { scopeProjectId: destination.id }, relations: ['model', 'model.provider'] });
    const importedRoute = importedAgents.find((agent) => agent.name === routeAgent.name)!.model!;
    const importedDirect = importedAgents.find((agent) => agent.name === directAgent.name)!;
    expect(importedRoute.executionSequence?.map((entry) => entry.type)).toEqual(['model', 'model', 'acp']);
    expect(importedRoute.executionSequence![2].id).toBe(destinationAcp.id);
    const importedConcrete = await modelRepo.findOneOrFail({ where: { id: importedRoute.executionSequence![0].id }, relations: ['provider'] });
    const importedProvider = importedConcrete.provider;
    expect(importedProvider.id).not.toBe(provider.id);
    expect(importedProvider.id).not.toBe(unrelated.id);
    expect(importedProvider.apiKey ?? '').toBe('');
    const hydrated = await moduleRef.get(AgentRepository).findAgentById(importedAgents.find((agent) => agent.name === routeAgent.name)!.id);
    expect(hydrated.resolvedExecutionSequence).toHaveLength(3);
    expect(hydrated.resolvedExecutionSequence![2].id).toBe(destinationAcp.id);
    const blankStage = hydrated.resolvedExecutionSequence![0].entity;
    expect(blankStage.provider.configurationRequired).toBe(true);
    const transport = new AiPort({ info() {} } as any, { create: () => { throw new Error('network transport must not be created'); } } as any);
    await expect(transport.getModelInstanceAsync(blankStage)).rejects.toThrow('without credentials');
    expect(importedProvider.credentials?.map((credential) => [credential.name, credential.apiKey])).toEqual([['Usage Y', ''], ['Usage Z', '']]);
    expect(importedRoute.executionSequence![0].credentialId).not.toBe(provider.credentials![0].id);
    expect(importedRoute.executionSequence![1].credentialId).toBe(importedDirect.executionSequence[0].credentialId);
    expect(importedRoute.executionSequence![0].credentialId).toBe(importedProvider.credentials![0].id);
    const stableIds = importedProvider.credentials!.map((credential) => credential.id);
    const expectedCounts = await counts();
    await providerRepo.update(importedProvider.id, { credentials: importedProvider.credentials!.map((credential, index) => ({ ...credential, apiKey: index === 0 ? 'destination-configured-private' : '' })) });
    await applySnapshot.execute(destination.id, exported);
    expect(await counts()).toEqual(expectedCounts);
    const reappliedProvider = await providerRepo.findOneByOrFail({ id: importedProvider.id });
    expect(reappliedProvider.credentials!.map((credential) => credential.id)).toEqual(stableIds);
    expect(reappliedProvider.credentials!.map((credential) => credential.apiKey)).toEqual(['destination-configured-private', '']);
    const reexported = await buildSnapshot.execute(destination.id);
    expect(JSON.stringify(reexported)).not.toContain('destination-configured-private');
    expect(reexported.harness.providers.find((item) => item.name === 'openai')!.credentials).toEqual(exported.harness.providers.find((item) => item.name === 'openai')!.credentials);
    expect((await providerRepo.findOneByOrFail({ id: unrelated.id })).apiKey).toBe('unrelated-local-private');
  }, 30000);

});
