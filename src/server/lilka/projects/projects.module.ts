import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyCoreModule } from '../agencies/agencies-core.module';
import { ProjectAgencyLinkContract } from '../agencies/domain/contracts/project-agency-link.contract';
import { AgencyVersionsModule } from '../agency-versions/agency-versions.module';
import { AgentsModule } from '../agents/agents.module';
import { ProjectLinkContract } from '../agents/domain/contracts/project-link.contract';
import { BrowseSessionEntity } from '../browse-sessions/domain/entities/browse-session.entity';
import { CommandsModule } from '../commands/commands.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { ExecutionTraceEntity } from '../execution-traces/domain/entities/execution-trace.entity';
import { ImprovementProposalEntity } from '../improvements/domain/entities/improvement-proposal.entity';
import { McpsModule } from '../mcps/mcps.module';
import { MemoriesModule } from '../memories/memories.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { ModelsModule } from '../models/models.module';
import { ProvidersModule } from '../providers/providers.module';
import { RecordingEntity } from '../recordings/domain/entities/recording.entity';
import { SkillEntity } from '../skills/domain/entities/skill.entity';
import { SkillFileEntity } from '../skills/domain/entities/skill-file.entity';
import { SkillsModule } from '../skills/skills.module';
import { StepsModule } from '../steps/steps.module';
import { TaskCommentEntity } from '../task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { TriggerEntity } from '../triggers/domain/entities/trigger.entity';
import { TaskRevisionEntity } from '../workspace-lineages/domain/entities/task-revision.entity';
import { TaskRevisionSetEntity } from '../workspace-lineages/domain/entities/task-revision-set.entity';
import { WorkspaceBundleEntity } from '../workspace-lineages/domain/entities/workspace-bundle.entity';
import { WorkspaceBundlePromotionEntity } from '../workspace-lineages/domain/entities/workspace-bundle-promotion.entity';
import { WorkspaceBundlePromotionMemberEntity } from '../workspace-lineages/domain/entities/workspace-bundle-promotion-member.entity';
import { WorkspaceLineageEntity } from '../workspace-lineages/domain/entities/workspace-lineage.entity';
import { AgencyLookupContract } from './domain/contracts/agency-lookup.contract';
import { AgentLookupContract } from './domain/contracts/agent-lookup.contract';
import { ConversationProjectContract } from './domain/contracts/conversation-project.contract';
import { ProjectSnapshotUnitOfWorkContract } from './domain/contracts/project-snapshot-unit-of-work.contract';
import { ProjectEntity } from './domain/entities/project.entity';
import { ProjectSyncMappingEntity } from './domain/entities/project-sync-mapping.entity';
import { ProjectRepository } from './domain/repositories/project.repository';
import { ProjectSyncMappingRepository } from './domain/repositories/project-sync-mapping.repository';
import { HarnessRefResolverService } from './domain/services/harness-ref-resolver.service';
import { ProjectWorkspacePolicyService } from './domain/services/project-workspace-policy.service';
import { AddConversationToProjectUseCase } from './domain/use-cases/add-conversation-to-project.use-case';
import { ApplyProjectSnapshotUseCase } from './domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from './domain/use-cases/build-project-snapshot.use-case';
import { CloneProjectGitOriginsUseCase } from './domain/use-cases/clone-project-git-origins.use-case';
import { CreateProjectUseCase } from './domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from './domain/use-cases/delete-project.use-case';
import { EnsureDefaultProjectUseCase } from './domain/use-cases/ensure-default-project.use-case';
import { ImportRemoteProjectsUseCase } from './domain/use-cases/import-remote-projects.use-case';
import { LinkAgencyToProjectUseCase } from './domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from './domain/use-cases/link-agent-to-project.use-case';
import { LinkProjectToRemoteUseCase } from './domain/use-cases/link-project-to-remote.use-case';
import { QueryProjectByIdUseCase } from './domain/use-cases/query-project-by-id.use-case';
import { QueryProjectMcpsUseCase } from './domain/use-cases/query-project-mcps.use-case';
import { QueryProjectProvidersUseCase } from './domain/use-cases/query-project-providers.use-case';
import { QueryProjectsUseCase } from './domain/use-cases/query-projects.use-case';
import { RemoveConversationFromProjectUseCase } from './domain/use-cases/remove-conversation-from-project.use-case';
import { SyncProjectGitOriginsUseCase } from './domain/use-cases/sync-project-git-origins.use-case';
import { UnlinkAgencyFromProjectUseCase } from './domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from './domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from './domain/use-cases/update-project.use-case';
import { UpdateProjectGitOriginsUseCase } from './domain/use-cases/update-project-git-origins.use-case';
import { ProjectRouter } from './inbound/routers/project.router';
import { AgencyLookupAdapter } from './outbound/adapters/agency-lookup.adapter';
import { AgencyProjectLinkAdapter } from './outbound/adapters/agency-project-link.adapter';
import { AgentLookupAdapter } from './outbound/adapters/agent-lookup.adapter';
import { AgentProjectLinkAdapter } from './outbound/adapters/agent-project-link.adapter';
import { ConversationProjectAdapter } from './outbound/adapters/conversation-project.adapter';
import { ProjectRepositoryAdapter } from './outbound/adapters/project.repository.adapter';
import { TypeOrmProjectSnapshotUnitOfWorkAdapter } from './outbound/adapters/typeorm-project-snapshot-unit-of-work.adapter';
import { TypeOrmProjectSyncMappingRepository } from './outbound/adapters/typeorm-project-sync-mapping.repository';
import { AssignOrphansToDefaultProjectSeed } from './outbound/seed/assign-orphans-to-default-project.seed';
import { ProjectGitOriginsMigrationSeed } from './outbound/seed/project-git-origins-migration.seed';
import { ProjectIntegrationPolicySeed } from './outbound/seed/project-integration-policy.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProjectEntity,
      ProjectSyncMappingEntity,
      MessageEntity,
      TaskEntity,
      TaskCommentEntity,
      TaskRevisionEntity,
      TaskRevisionSetEntity,
      WorkspaceBundleEntity,
      WorkspaceLineageEntity,
      WorkspaceBundlePromotionEntity,
      WorkspaceBundlePromotionMemberEntity,
      ExecutionTraceEntity,
      BrowseSessionEntity,
      RecordingEntity,
      TriggerEntity,
      ImprovementProposalEntity,
      SkillEntity,
      SkillFileEntity,
    ]),
    forwardRef(() => AgencyCoreModule),
    AgencyVersionsModule,
    forwardRef(() => AgentsModule),
    ConversationsModule,
    CommandsModule,
    McpsModule,
    ModelsModule,
    ProvidersModule,
    SkillsModule,
    StepsModule,
    forwardRef(() => MemoriesModule),
  ],
  providers: [
    ProjectRouter,
    { provide: ProjectRepository, useClass: ProjectRepositoryAdapter },
    { provide: ProjectSyncMappingRepository, useClass: TypeOrmProjectSyncMappingRepository },
    { provide: ProjectSnapshotUnitOfWorkContract, useClass: TypeOrmProjectSnapshotUnitOfWorkAdapter },
    HarnessRefResolverService,
    ProjectWorkspacePolicyService,
    CreateProjectUseCase,
    EnsureDefaultProjectUseCase,
    QueryProjectsUseCase,
    EnsureDefaultProjectUseCase,
    QueryProjectByIdUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    LinkAgentToProjectUseCase,
    UnlinkAgentFromProjectUseCase,
    LinkAgencyToProjectUseCase,
    UnlinkAgencyFromProjectUseCase,
    AddConversationToProjectUseCase,
    RemoveConversationFromProjectUseCase,
    BuildProjectSnapshotUseCase,
    ApplyProjectSnapshotUseCase,
    LinkProjectToRemoteUseCase,
    ImportRemoteProjectsUseCase,
    QueryProjectProvidersUseCase,
    QueryProjectMcpsUseCase,
    SyncProjectGitOriginsUseCase,
    UpdateProjectGitOriginsUseCase,
    CloneProjectGitOriginsUseCase,
    { provide: AgentLookupContract, useClass: AgentLookupAdapter },
    { provide: AgencyLookupContract, useClass: AgencyLookupAdapter },
    { provide: ProjectAgencyLinkContract, useClass: AgencyProjectLinkAdapter },
    { provide: ProjectLinkContract, useClass: AgentProjectLinkAdapter },
    { provide: ConversationProjectContract, useClass: ConversationProjectAdapter },
    AssignOrphansToDefaultProjectSeed,
    ProjectIntegrationPolicySeed,
    ProjectGitOriginsMigrationSeed,
  ],
  exports: [
    ProjectRepository,
    ProjectWorkspacePolicyService,
    HarnessRefResolverService,
    ProjectSnapshotUnitOfWorkContract,
    EnsureDefaultProjectUseCase,
    QueryProjectsUseCase,
    CreateProjectUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    LinkAgentToProjectUseCase,
    UnlinkAgentFromProjectUseCase,
    LinkAgencyToProjectUseCase,
    UnlinkAgencyFromProjectUseCase,
    BuildProjectSnapshotUseCase,
    ApplyProjectSnapshotUseCase,
    ImportRemoteProjectsUseCase,
    ProjectAgencyLinkContract,
    ProjectLinkContract,
    AssignOrphansToDefaultProjectSeed,
  ],
})
export class ProjectsModule {}
