import { CloneLocalProjectUseCase } from './domain/use-cases/clone-local-project.use-case';
import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpBindingsModule } from '@/server/lilka/acps/acp-bindings.module';
import { AcpProviderEntity } from '../acps/domain/entities/acp-provider.entity';
import { AgencyModule } from '../agencies/agencies.module';
import { AgencyCoreModule } from '../agencies/agencies-core.module';
import { ProjectAgencyLinkContract } from '../agencies/domain/contracts/project-agency-link.contract';
import { AgencyVersionsModule } from '../agency-versions/agency-versions.module';
import { AgentsModule } from '../agents/agents.module';
import { ProjectLinkContract } from '../agents/domain/contracts/project-link.contract';
import { CommandsModule } from '../commands/commands.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { ExecutionTraceEntity } from '../execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '../execution-traces/domain/entities/trace-event.entity';
import { GuidesModule } from '../guides/guides.module';
import { HookActionEntity } from '../hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '../hooks/domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '../hooks/domain/entities/hook-migration-diagnostic.entity';
import { HooksModule } from '../hooks/hooks.module';
import { ImprovementProposalEntity } from '../improvements/domain/entities/improvement-proposal.entity';
import { KnowledgeLabsModule } from '../knowledge-labs/knowledge-labs.module';
import { McpsModule } from '../mcps/mcps.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { ModelsModule } from '../models/models.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ProvidersModule } from '../providers/providers.module';
import { SecretsModule } from '../secrets/secrets.module';
import { RecordingEntity } from '../recordings/domain/entities/recording.entity';
import { SkillEntity } from '../skills/domain/entities/skill.entity';
import { SkillFileEntity } from '../skills/domain/entities/skill-file.entity';
import { SkillsModule } from '../skills/skills.module';
import { StepsModule } from '../steps/steps.module';
import { TaskCommentEntity } from '../task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { CustomToolApprovalEntity, CustomToolPackEntity, CustomToolRevisionEntity } from '../tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '../tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '../tools/domain/entities/tool-group.entity';
import { TriggerEntity } from '../triggers/domain/entities/trigger.entity';
import { AgencyLookupContract } from './domain/contracts/agency-lookup.contract';
import { AgentLookupContract } from './domain/contracts/agent-lookup.contract';
import { ConversationProjectContract } from './domain/contracts/conversation-project.contract';
import { ProjectSnapshotUnitOfWorkContract } from './domain/contracts/project-snapshot-unit-of-work.contract';
import { ProjectEntity } from './domain/entities/project.entity';
import { ProjectSyncMappingEntity } from './domain/entities/project-sync-mapping.entity';
import {
  ProjectWorkspaceBundleEntity,
  ProjectWorkspaceLineageEntity,
  ProjectWorkspacePromotionEntity,
  ProjectWorkspaceRevisionEntity,
  ProjectWorkspaceRevisionSetEntity,
} from './domain/entities/project-workspace.entity';
import { ProjectRepository } from './domain/repositories/project.repository';
import { ProjectSyncMappingRepository } from './domain/repositories/project-sync-mapping.repository';
import { ProjectWorkspaceSnapshotRepository } from './domain/repositories/project-workspace-snapshot.repository';
import { HarnessRefResolverService } from './domain/services/harness-ref-resolver.service';
import { HarnessRepositoryPolicyService } from './domain/services/harness-repository-policy.service';
import { ProjectHarnessCreationDetectorService } from './domain/services/project-harness-creation-detector.service';
import { ProjectSystemOneConnectionService } from './domain/services/project-system-one-connection.service';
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
import { ProjectMemoryInjectionSeed } from './outbound/seed/project-memory-injection.seed';
import { ProjectSystemOneSettingsSeed } from './outbound/seed/project-system-one-settings.seed';
import { ProjectWorkspaceSnapshotMigrationSeed } from './outbound/seed/project-workspace-snapshot-migration.seed';
import { ResourceNameUniquenessMigrationSeed } from './outbound/seed/resource-name-uniqueness-migration.seed';
import { SyncProjectAgencyLinksSeed } from './outbound/seed/sync-project-agency-links.seed';

@Module({
  imports: [
    forwardRef(() => HooksModule),
    AcpBindingsModule,
    TypeOrmModule.forFeature([
      AcpProviderEntity,
      ProjectEntity,
      ProjectSyncMappingEntity,
      ProjectWorkspaceBundleEntity,
      ProjectWorkspaceLineageEntity,
      ProjectWorkspaceRevisionSetEntity,
      ProjectWorkspaceRevisionEntity,
      ProjectWorkspacePromotionEntity,
      MessageEntity,
      TaskEntity,
      TaskCommentEntity,
      ExecutionTraceEntity,
      TraceEventEntity,
      RecordingEntity,
      TriggerEntity,
      ImprovementProposalEntity,
      HookDefinitionEntity,
      HookActionEntity,
      HookMigrationDiagnosticEntity,
      SkillEntity,
      SkillFileEntity,
      ToolEntity,
      ToolGroupEntity,
      CustomToolPackEntity,
      CustomToolRevisionEntity,
      CustomToolApprovalEntity,
    ]),
    forwardRef(() => AgencyCoreModule),
    forwardRef(() => AgencyModule),
    AgencyVersionsModule,
    forwardRef(() => AgentsModule),
    ConversationsModule,
    CommandsModule,
    McpsModule,
    KnowledgeLabsModule,
    GuidesModule,
    ModelsModule,
    ProvidersModule,
    SecretsModule,
    forwardRef(() => PluginsModule),
    SkillsModule,
    StepsModule,
  ],
  providers: [
    ProjectRouter,
    { provide: ProjectRepository, useClass: ProjectRepositoryAdapter },
    { provide: ProjectSyncMappingRepository, useClass: TypeOrmProjectSyncMappingRepository },
    { provide: ProjectSnapshotUnitOfWorkContract, useClass: TypeOrmProjectSnapshotUnitOfWorkAdapter },
    ProjectWorkspaceSnapshotRepository,
    HarnessRefResolverService,
    ProjectWorkspacePolicyService,
    HarnessRepositoryPolicyService,
    ProjectHarnessCreationDetectorService,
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
    CloneLocalProjectUseCase,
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
    ProjectMemoryInjectionSeed,
    ProjectSystemOneSettingsSeed,
    ProjectSystemOneConnectionService,
    ProjectGitOriginsMigrationSeed,
    ProjectWorkspaceSnapshotMigrationSeed,
    ResourceNameUniquenessMigrationSeed,
    SyncProjectAgencyLinksSeed,
  ],
  exports: [
    ProjectRepository,
    ProjectWorkspacePolicyService,
    HarnessRepositoryPolicyService,
    HarnessRefResolverService,
    ProjectSnapshotUnitOfWorkContract,
    EnsureDefaultProjectUseCase,
    QueryProjectsUseCase,
    QueryProjectByIdUseCase,
    CreateProjectUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    LinkAgentToProjectUseCase,
    UnlinkAgentFromProjectUseCase,
    LinkAgencyToProjectUseCase,
    UnlinkAgencyFromProjectUseCase,
    BuildProjectSnapshotUseCase,
    ApplyProjectSnapshotUseCase,
    CloneLocalProjectUseCase,
    ImportRemoteProjectsUseCase,
    ProjectAgencyLinkContract,
    ProjectLinkContract,
    AssignOrphansToDefaultProjectSeed,
  ],
})
export class ProjectsModule {}
