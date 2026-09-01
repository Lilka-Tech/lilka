import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { MemoryEntryEntity } from '@/server/lilka/memories/domain/entities/memory-entry.entity';
import { MemoryProfileEntity } from '@/server/lilka/memories/domain/entities/memory-profile.entity';
import { MemoryScopeSettingEntity } from '@/server/lilka/memories/domain/entities/memory-scope-setting.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { GlobalModule } from '@/server/shared/modules/global.module';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';

const entitiesPath = path.join(__dirname, '../../../../../src/**/*.entity{.ts,.js}');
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
          toolUseMode: AgentCapabilityMode.DIRECT,
          skillUseMode: AgentCapabilityMode.DIRECT,
          mcpUseMode: AgentCapabilityMode.DIRECT,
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
        { ref: 'agency:source', name: 'Source agency', description: 'Trigger source agency', entryStepRef: null, steps: [], versions: [] },
      ],
      commands: [{ ref: 'command:main', name: 'Run', description: 'Run command', inputTemplate: '{{input}}' }],
      mcps: [{ ref: 'mcp:main', name: 'Fixture MCP', tools: [{ name: 'lookup', description: 'Lookup', parametersSchema: { type: 'object' } }] }],
      skills: [{ ref: 'skill:main', name: 'Fixture skill', description: 'Skill', files: [{ path: 'SKILL.md', content: '# Skill' }] }],
    },
    memories: {
      profile: {
        content: '# Project memory\n## Architecture and business behavior\nFixture project profile.',
        active: true,
        version: 2,
        source: 'test',
        updatedAt: now,
      },
      entries: [{ ref: 'memory:main', title: 'Memory', content: 'Remember this', tags: ['fixture'], active: true, source: 'test', updatedAt: now }],
      scopeSetting: { enabled: true, maxContextEntries: 12, config: { mode: 'fixture' } },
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
          messages: [{ ref: 'message:main', role: MessageRole.USER, content: 'Hello', createdAt: now }],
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
      traces: [{ ref: 'trace:main', taskRef: 'task:main', conversationRef: 'conversation:main', status: 'completed', createdAt: now, completedAt: now }],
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
  };
}

describe('project snapshot comprehensive integration', () => {
  let moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
  let dataSource: DataSource;
  let applySnapshot: ApplyProjectSnapshotUseCase;
  let buildSnapshot: BuildProjectSnapshotUseCase;
  let projects: LateFailingProjectRepositoryAdapter;
  let project: ProjectEntity;

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({ type: 'sqlite', database: ':memory:', entities: [entitiesPath], synchronize: true, autoLoadEntities: true }),
        LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
        GlobalModule,
        ProjectsModule,
      ],
    });
    builder.overrideProvider(ProjectRepository).useClass(LateFailingProjectRepositoryAdapter);
    moduleRef = await builder.compile();
    dataSource = moduleRef.get(DataSource);
    applySnapshot = moduleRef.get(ApplyProjectSnapshotUseCase);
    buildSnapshot = moduleRef.get(BuildProjectSnapshotUseCase);
    projects = moduleRef.get(ProjectRepository) as LateFailingProjectRepositoryAdapter;
    project = await dataSource.getRepository(ProjectEntity).save({ name: 'Before', visibility: ProjectVisibility.PRIVATE });
  });

  afterAll(async () => {
    await moduleRef?.close();
  });

  const aggregateEntities = [
    AgentEntity,
    AgencyEntity,
    StepEntity,
    AgencyVersionEntity,
    CommandEntity,
    McpEntity,
    SkillEntity,
    SkillFileEntity,
    MemoryEntryEntity,
    MemoryProfileEntity,
    MemoryScopeSettingEntity,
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
  ] as const;

  async function counts() {
    return Object.fromEntries(await Promise.all(aggregateEntities.map(async (entity) => [entity.name, await dataSource.getRepository(entity).count()])));
  }

  it('reapplies every V6 collection idempotently and preserves all trigger references', async () => {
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
      MemoryEntryEntity: 1,
      MemoryScopeSettingEntity: 1,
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
      MemoryProfileEntity: 1,
    });

    const importedProvider = await dataSource.getRepository(ProviderEntity).findOneByOrFail({ name: 'Imported provider' });
    expect(importedProvider).toMatchObject({ baseUrl: 'https://models.example.test/v1', configurationRequired: true });
    expect(importedProvider.apiKey).toBeFalsy();
    expect(importedProvider.authFields?.[0]).toMatchObject({ name: 'Authorization', value: '' });
    await dataSource.getRepository(MemoryEntryEntity).save({
      scopeType: MemoryScopeType.USER,
      scopeId: project.id,
      title: 'Private user memory',
      content: 'PRIVATE_USER_MEMORY_MUST_NOT_BE_SHARED',
      active: true,
    });
    const roundTrip = await buildSnapshot.execute(project.id);
    expect(roundTrip.harness.providers[0]).not.toHaveProperty('apiKey');
    expect(JSON.stringify(roundTrip)).not.toContain('value');
    expect(JSON.stringify(roundTrip)).not.toContain('PRIVATE_USER_MEMORY_MUST_NOT_BE_SHARED');
    expect(JSON.stringify(roundTrip.tasks.traces)).not.toContain('instructionContexts');
    expect(roundTrip.harness.agents[0]?.modelRef).toBe(roundTrip.harness.models[0]?.ref);
    expect(roundTrip.memories.profile?.content).toContain('Fixture project profile');

    const trigger = await dataSource.getRepository(TriggerEntity).findOneByOrFail({ projectId: project.id });
    const mappings = new Map(firstMappings.map((mapping) => [mapping.harnessRef, mapping.localId]));
    expect(trigger).toMatchObject({
      agencyId: mappings.get('agency:main'),
      agentId: mappings.get('agent:main'),
      sourceAgencyId: mappings.get('agency:source'),
      conversationId: mappings.get('conversation:main'),
      isActive: false,
    });

    await applySnapshot.execute(project.id, snapshot, { reviewedHarness: true });
    expect((await dataSource.getRepository(TriggerEntity).findOneByOrFail({ projectId: project.id })).isActive).toBe(true);

    expect(roundTrip.tasks.items).toHaveLength(1);
  });

  it('rolls back every aggregate when the final project update fails', async () => {
    const beforeCounts = await counts();
    const beforeProject = await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id });
    projects.failAtFinalUpdate = true;

    await expect(applySnapshot.execute(project.id, comprehensiveSnapshot('Must roll back'))).rejects.toThrow('injected failure after complete snapshot apply');
    projects.failAtFinalUpdate = false;

    expect(await counts()).toEqual(beforeCounts);
    expect(await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id })).toEqual(beforeProject);
  });
});
