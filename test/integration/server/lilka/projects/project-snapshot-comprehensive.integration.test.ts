import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { BrowseSessionEntity } from '@/server/lilka/browse-sessions/domain/entities/browse-session.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { MemoryEntryEntity } from '@/server/lilka/memories/domain/entities/memory-entry.entity';
import { MemoryScopeSettingEntity } from '@/server/lilka/memories/domain/entities/memory-scope-setting.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TaskRevisionEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision.entity';
import { TaskRevisionSetEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision-set.entity';
import { WorkspaceBundleEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle.entity';
import { WorkspaceBundlePromotionEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle-promotion.entity';
import { WorkspaceBundlePromotionMemberEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle-promotion-member.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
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
    schemaVersion: 3,
    meta: {
      name,
      emoji: '🧪',
      description: 'Every V3 collection',
      visibility: ProjectVisibility.PRIVATE,
      linkedAgentRefs: ['agent:main'],
      linkedAgencyRefs: ['agency:main', 'agency:source'],
    },
    harness: {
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
        },
      ],
      agencies: [
        {
          ref: 'agency:main',
          name: 'Main agency',
          description: 'Target agency',
          steps: [
            {
              ref: 'step:main',
              name: 'Execute',
              description: 'Execute work',
              order: 0,
              stepKind: 'standard',
              agentRef: 'agent:main',
              subAgencyRef: 'agency:source',
              allowedNextStepRefs: ['step:final'],
              maxRetries: 1,
            },
            {
              ref: 'step:final',
              name: 'Finalizado',
              order: 1,
              stepKind: 'final',
              allowedNextStepRefs: [],
              maxRetries: 0,
            },
          ],
          versions: [{ version: 0, snapshotJson: { fixture: true }, isCurrent: true }],
        },
        { ref: 'agency:source', name: 'Source agency', description: 'Trigger source agency', steps: [], versions: [] },
      ],
      commands: [{ ref: 'command:main', name: 'Run', description: 'Run command', inputTemplate: '{{input}}' }],
      mcps: [{ ref: 'mcp:main', name: 'Fixture MCP', tools: [{ name: 'lookup', description: 'Lookup', parametersSchema: { type: 'object' } }] }],
      skills: [{ ref: 'skill:main', name: 'Fixture skill', description: 'Skill', files: [{ path: 'SKILL.md', content: '# Skill' }] }],
    },
    memories: {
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
      revisions: [
        {
          ref: 'revision:main',
          taskRef: 'task:main',
          lineageRef: 'lineage:main',
          baseSha: 'base',
          headSha: 'head',
          branch: 'fixture',
          changedFiles: ['a.ts'],
          executionStatus: 'completed',
          reviewStatus: 'approved',
          revisionSetRef: 'revision-set:main',
          createdAt: now,
        },
      ],
      comments: [
        {
          ref: 'comment:main',
          taskRef: 'task:main',
          lineageRef: 'lineage:main',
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
    workspaces: {
      bundles: [
        {
          ref: 'bundle:main',
          rootTaskRef: 'task:main',
          rootConversationRef: 'conversation:main',
          status: 'promoted',
          schemaVersion: 1,
          lastMeaningfulActivityAt: now,
        },
      ],
      lineages: [
        {
          ref: 'lineage:main',
          bundleRef: 'bundle:main',
          repositoryRelativePath: 'packages/api',
          repositoryId: 'repo-api',
          rootTaskRef: 'task:main',
          rootConversationRef: 'conversation:main',
          destinationBranch: 'main',
          baseSha: 'base',
          continuationHeadSha: 'head',
          status: 'promoted',
          promotedRevisionRef: 'revision:main',
          promotedAt: now,
          pendingFeedback: false,
        },
      ],
      revisionSets: [
        {
          ref: 'revision-set:main',
          taskRef: 'task:main',
          bundleRef: 'bundle:main',
          attempt: 1,
          status: 'complete',
          executionStatus: 'completed',
          expectedMemberCount: 1,
          capturedMemberCount: 1,
        },
      ],
      promotions: [
        {
          ref: 'promotion:main',
          bundleRef: 'bundle:main',
          revisionSetRef: 'revision-set:main',
          status: 'complete',
          completedAt: now,
          members: [
            {
              ref: 'promotion-member:main',
              lineageRef: 'lineage:main',
              revisionRef: 'revision:main',
              status: 'promoted',
              promotedSha: 'head',
              completedAt: now,
            },
          ],
        },
      ],
    },
    browserSessions: [{ ref: 'browser:main', name: 'Browser', headless: true, defaultForProject: true, updatedAt: now }],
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
    MemoryScopeSettingEntity,
    ConversationEntity,
    MessageEntity,
    TaskEntity,
    TaskRevisionEntity,
    TaskRevisionSetEntity,
    WorkspaceBundleEntity,
    WorkspaceLineageEntity,
    WorkspaceBundlePromotionEntity,
    WorkspaceBundlePromotionMemberEntity,
    TaskCommentEntity,
    ExecutionTraceEntity,
    BrowseSessionEntity,
    RecordingEntity,
    TriggerEntity,
    ImprovementProposalEntity,
    ProjectSyncMappingEntity,
  ] as const;

  async function counts() {
    return Object.fromEntries(await Promise.all(aggregateEntities.map(async (entity) => [entity.name, await dataSource.getRepository(entity).count()])));
  }

  it('reapplies every V3 collection idempotently and preserves all trigger references', async () => {
    const snapshot = comprehensiveSnapshot();
    await applySnapshot.execute(project.id, snapshot);
    const firstCounts = await counts();
    const firstMappings = await dataSource.getRepository(ProjectSyncMappingEntity).find({ order: { harnessRef: 'ASC' } });

    await applySnapshot.execute(project.id, snapshot);

    expect(await counts()).toEqual(firstCounts);
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).find({ order: { harnessRef: 'ASC' } })).toEqual(firstMappings);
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
      TaskRevisionEntity: 1,
      TaskRevisionSetEntity: 1,
      WorkspaceBundleEntity: 1,
      WorkspaceLineageEntity: 1,
      WorkspaceBundlePromotionEntity: 1,
      WorkspaceBundlePromotionMemberEntity: 1,
      TaskCommentEntity: 1,
      ExecutionTraceEntity: 1,
      BrowseSessionEntity: 1,
      RecordingEntity: 1,
      TriggerEntity: 1,
      ImprovementProposalEntity: 1,
    });

    const trigger = await dataSource.getRepository(TriggerEntity).findOneByOrFail({ projectId: project.id });
    const mappings = new Map(firstMappings.map((mapping) => [mapping.harnessRef, mapping.localId]));
    expect(trigger).toMatchObject({
      agencyId: mappings.get('agency:main'),
      agentId: mappings.get('agent:main'),
      sourceAgencyId: mappings.get('agency:source'),
      conversationId: mappings.get('conversation:main'),
      isActive: false,
    });

    const importedBundle = await dataSource.getRepository(WorkspaceBundleEntity).findOneByOrFail({ projectId: project.id });
    const importedLineage = await dataSource.getRepository(WorkspaceLineageEntity).findOneByOrFail({ projectId: project.id });
    expect(importedBundle).toMatchObject({ activeCompositeRootPath: null, status: 'degraded', sourceRootPath: '' });
    expect(importedLineage).toMatchObject({ repositoryRelativePath: 'packages/api', repositoryPath: 'packages/api', activeWorktreePath: null });

    const roundTrip = await buildSnapshot.execute(project.id);
    expect(roundTrip.workspaces).toMatchObject({
      bundles: [{ status: 'degraded' }],
      lineages: [{ repositoryRelativePath: 'packages/api', repositoryId: 'repo-api' }],
      revisionSets: [{ expectedMemberCount: 1, capturedMemberCount: 1 }],
      promotions: [{ status: 'complete', members: [{ promotedSha: 'head' }] }],
    });
    expect(JSON.stringify(roundTrip.workspaces)).not.toContain('/private/');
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
