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
import { ConversationWorkspaceSegmentEntity } from './domain/entities/conversation-workspace-segment.entity';
import { TaskRevisionEntity } from './domain/entities/task-revision.entity';
import { TaskRevisionSetEntity } from './domain/entities/task-revision-set.entity';
import { WorkspaceBundleEntity } from './domain/entities/workspace-bundle.entity';
import { WorkspaceBundlePromotionEntity } from './domain/entities/workspace-bundle-promotion.entity';
import { WorkspaceBundlePromotionMemberEntity } from './domain/entities/workspace-bundle-promotion-member.entity';
import { WorkspaceLineageEntity } from './domain/entities/workspace-lineage.entity';
import { WorkspaceReconciliationRequestEntity } from './domain/entities/workspace-reconciliation-request.entity';
import { WorkspaceRootEntity } from './domain/entities/workspace-root.entity';
import { WorkspaceRootEventEntity } from './domain/entities/workspace-root-event.entity';
import { WorkspaceRootPromotionEntity } from './domain/entities/workspace-root-promotion.entity';
import { WorkspaceSessionEntity } from './domain/entities/workspace-session.entity';
import { ConversationWorkspaceSegmentRepository } from './domain/repositories/conversation-workspace-segment.repository';
import { TaskRevisionRepository } from './domain/repositories/task-revision.repository';
import { TaskRevisionSetRepository } from './domain/repositories/task-revision-set.repository';
import { WorkspaceBundleRepository } from './domain/repositories/workspace-bundle.repository';
import { WorkspaceBundlePromotionRepository } from './domain/repositories/workspace-bundle-promotion.repository';
import { WorkspaceLineageRepository } from './domain/repositories/workspace-lineage.repository';
import { WorkspaceReconciliationRequestRepository } from './domain/repositories/workspace-reconciliation-request.repository';
import { WorkspaceRootRepository } from './domain/repositories/workspace-root.repository';
import { WorkspaceRootPromotionRepository } from './domain/repositories/workspace-root-promotion.repository';
import { WorkspaceSessionRepository } from './domain/repositories/workspace-session.repository';
import { CompositeWorkspaceFilesService } from './domain/services/composite-workspace-files.service';
import { CompositeWorkspaceProvisionerService } from './domain/services/composite-workspace-provisioner.service';
import { ConversationWorkspaceResolverService } from './domain/services/conversation-workspace-resolver.service';
import { TaskCompositeWorkspaceService } from './domain/services/task-composite-workspace.service';
import { WorkspaceBundlePromotionService } from './domain/services/workspace-bundle-promotion.service';
import { WorkspaceGitService } from './domain/services/workspace-git.service';
import { WorkspaceLineageService } from './domain/services/workspace-lineage.service';
import { WorkspacePromotionLeaseService } from './domain/services/workspace-promotion-lease.service';
import { WorkspaceRootService } from './domain/services/workspace-root.service';
import { WorkspaceRootEventService } from './domain/services/workspace-root-event.service';
import { WorkspaceRootIntegrationCoordinatorService } from './domain/services/workspace-root-integration-coordinator.service';
import { WorkspaceRootPromotionService } from './domain/services/workspace-root-promotion.service';
import { WorkspaceSessionGitQueueService } from './domain/services/workspace-session-git-queue.service';
import { WorkspaceLineageRouter } from './inbound/routers/workspace-lineage.router';
import { CompositeWorkspaceMembershipCoordinatorSeed } from './outbound/seed/composite-workspace-membership-coordinator.seed';
import { CompositeWorkspaceMigrationSeed } from './outbound/seed/composite-workspace-migration.seed';
import { ConversationWorkspaceMigrationSeed } from './outbound/seed/conversation-workspace-migration.seed';
import { WorkspacePromotionCoordinatorSeed } from './outbound/seed/workspace-promotion-coordinator.seed';
import { WorkspaceRootMigrationSeed } from './outbound/seed/workspace-root-migration.seed';
import { WorkspaceRootPromotionRecoverySeed } from './outbound/seed/workspace-root-promotion-recovery.seed';
import { WorkspaceRootReconciliationSeed } from './outbound/seed/workspace-root-reconciliation.seed';
import { WorkspaceSessionMigrationSeed } from './outbound/seed/workspace-session-migration.seed';
import { WorkspaceRootTools } from './outbound/tools/workspace-root.tools';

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
      WorkspaceRootEntity,
      WorkspaceRootPromotionEntity,
      TaskRevisionEntity,
      WorkspaceSessionEntity,
      ConversationWorkspaceSegmentEntity,
      WorkspaceReconciliationRequestEntity,
      WorkspaceRootEventEntity,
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
    WorkspaceRootRepository,
    WorkspaceRootPromotionRepository,
    WorkspaceSessionRepository,
    ConversationWorkspaceSegmentRepository,
    WorkspaceReconciliationRequestRepository,
    TaskRevisionRepository,
    WorkspaceBundleRepository,
    TaskRevisionSetRepository,
    WorkspaceBundlePromotionRepository,
    WorkspaceGitService,
    WorkspaceLineageService,
    WorkspaceRootService,
    WorkspaceRootIntegrationCoordinatorService,
    WorkspaceRootPromotionService,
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
    WorkspaceRootMigrationSeed,
    WorkspaceRootPromotionRecoverySeed,
    WorkspaceRootReconciliationSeed,
    WorkspaceRootTools,
    WorkspaceRootEventService,
    CompositeWorkspaceMigrationSeed,
    CompositeWorkspaceMembershipCoordinatorSeed,
  ],
  exports: [
    WorkspaceLineageService,
    WorkspaceRootService,
    WorkspaceRootIntegrationCoordinatorService,
    WorkspaceRootRepository,
    WorkspaceLineageRepository,
    WorkspaceRootPromotionRepository,
    WorkspaceRootPromotionService,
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
    ConversationWorkspaceSegmentRepository,
    WorkspaceReconciliationRequestRepository,
    WorkspaceRootMigrationSeed,
    WorkspaceRootEventService,
  ],
})
export class WorkspaceLineagesModule {}
