import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ChangeScopeRepositoryEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope-repository.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { TaskRevisionEntity } from './domain/entities/task-revision.entity';
import { TaskRevisionSetEntity } from './domain/entities/task-revision-set.entity';
import { WorkspaceBundleEntity } from './domain/entities/workspace-bundle.entity';
import { WorkspaceBundlePromotionEntity } from './domain/entities/workspace-bundle-promotion.entity';
import { WorkspaceBundlePromotionMemberEntity } from './domain/entities/workspace-bundle-promotion-member.entity';
import { WorkspaceLineageEntity } from './domain/entities/workspace-lineage.entity';
import { WorkspaceSessionEntity } from './domain/entities/workspace-session.entity';
import { TaskRevisionRepository } from './domain/repositories/task-revision.repository';
import { TaskRevisionSetRepository } from './domain/repositories/task-revision-set.repository';
import { WorkspaceBundleRepository } from './domain/repositories/workspace-bundle.repository';
import { WorkspaceBundlePromotionRepository } from './domain/repositories/workspace-bundle-promotion.repository';
import { WorkspaceLineageRepository } from './domain/repositories/workspace-lineage.repository';
import { WorkspaceSessionRepository } from './domain/repositories/workspace-session.repository';
import { CompositeWorkspaceFilesService } from './domain/services/composite-workspace-files.service';
import { CompositeWorkspaceProvisionerService } from './domain/services/composite-workspace-provisioner.service';
import { ConversationWorkspaceResolverService } from './domain/services/conversation-workspace-resolver.service';
import { TaskCompositeWorkspaceService } from './domain/services/task-composite-workspace.service';
import { WorkspaceBundlePromotionService } from './domain/services/workspace-bundle-promotion.service';
import { WorkspaceGitService } from './domain/services/workspace-git.service';
import { WorkspaceLineageService } from './domain/services/workspace-lineage.service';
import { WorkspacePromotionLeaseService } from './domain/services/workspace-promotion-lease.service';
import { WorkspaceSessionGitQueueService } from './domain/services/workspace-session-git-queue.service';
import { WorkspaceLineageRouter } from './inbound/routers/workspace-lineage.router';
import { CompositeWorkspaceMembershipCoordinatorSeed } from './outbound/seed/composite-workspace-membership-coordinator.seed';
import { CompositeWorkspaceMigrationSeed } from './outbound/seed/composite-workspace-migration.seed';
import { ConversationWorkspaceMigrationSeed } from './outbound/seed/conversation-workspace-migration.seed';
import { WorkspacePromotionCoordinatorSeed } from './outbound/seed/workspace-promotion-coordinator.seed';
import { WorkspaceSessionMigrationSeed } from './outbound/seed/workspace-session-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TaskEntity,
      ChangeScopeEntity,
      ChangeScopeRepositoryEntity,
      ConversationEntity,
      MessageEntity,
      ProjectEntity,
      WorkspaceLineageEntity,
      TaskRevisionEntity,
      WorkspaceSessionEntity,
      WorkspaceBundleEntity,
      TaskRevisionSetEntity,
      WorkspaceBundlePromotionEntity,
      WorkspaceBundlePromotionMemberEntity,
    ]),
    ToolsModule,
    ExecutionTracesModule,
  ],
  providers: [
    WorkspaceLineageRouter,
    WorkspaceLineageRepository,
    WorkspaceSessionRepository,
    TaskRevisionRepository,
    WorkspaceBundleRepository,
    WorkspaceLineageRepository,
    TaskRevisionSetRepository,
    WorkspaceBundlePromotionRepository,
    WorkspaceGitService,
    WorkspaceLineageService,
    WorkspaceSessionGitQueueService,
    WorkspacePromotionLeaseService,
    WorkspaceBundlePromotionService,
    CompositeWorkspaceProvisionerService,
    CompositeWorkspaceFilesService,
    TaskCompositeWorkspaceService,
    ConversationWorkspaceResolverService,
    ConversationWorkspaceMigrationSeed,
    WorkspacePromotionCoordinatorSeed,
    WorkspaceSessionMigrationSeed,
    CompositeWorkspaceMigrationSeed,
    CompositeWorkspaceMembershipCoordinatorSeed,
  ],
  exports: [
    WorkspaceLineageService,
    ConversationWorkspaceResolverService,
    WorkspaceGitService,
    TaskRevisionRepository,
    WorkspaceSessionRepository,
    WorkspaceSessionGitQueueService,
    WorkspaceBundleRepository,
    TaskRevisionSetRepository,
    WorkspaceBundlePromotionRepository,
    WorkspaceBundlePromotionService,
    CompositeWorkspaceProvisionerService,
    CompositeWorkspaceFilesService,
    TaskCompositeWorkspaceService,
  ],
})
export class WorkspaceLineagesModule {}
