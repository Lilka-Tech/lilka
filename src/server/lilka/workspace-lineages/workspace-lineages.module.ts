import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { TaskRevisionEntity } from './domain/entities/task-revision.entity';
import { WorkspaceLineageEntity } from './domain/entities/workspace-lineage.entity';
import { WorkspaceSessionEntity } from './domain/entities/workspace-session.entity';
import { TaskRevisionRepository } from './domain/repositories/task-revision.repository';
import { WorkspaceLineageRepository } from './domain/repositories/workspace-lineage.repository';
import { WorkspaceSessionRepository } from './domain/repositories/workspace-session.repository';
import { ConversationWorkspaceResolverService } from './domain/services/conversation-workspace-resolver.service';
import { WorkspaceGitService } from './domain/services/workspace-git.service';
import { WorkspaceLineageService } from './domain/services/workspace-lineage.service';
import { WorkspacePromotionLeaseService } from './domain/services/workspace-promotion-lease.service';
import { WorkspaceSessionGitQueueService } from './domain/services/workspace-session-git-queue.service';
import { WorkspaceLineageRouter } from './inbound/routers/workspace-lineage.router';
import { ConversationWorkspaceMigrationSeed } from './outbound/seed/conversation-workspace-migration.seed';
import { WorkspacePromotionCoordinatorSeed } from './outbound/seed/workspace-promotion-coordinator.seed';
import { WorkspaceSessionMigrationSeed } from './outbound/seed/workspace-session-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TaskEntity,
      ConversationEntity,
      MessageEntity,
      ProjectEntity,
      WorkspaceLineageEntity,
      TaskRevisionEntity,
      WorkspaceSessionEntity,
    ]),
    ToolsModule,
    ExecutionTracesModule,
  ],
  providers: [
    WorkspaceLineageRouter,
    WorkspaceLineageRepository,
    WorkspaceSessionRepository,
    TaskRevisionRepository,
    WorkspaceGitService,
    WorkspaceLineageService,
    WorkspaceSessionGitQueueService,
    WorkspacePromotionLeaseService,
    ConversationWorkspaceResolverService,
    ConversationWorkspaceMigrationSeed,
    WorkspacePromotionCoordinatorSeed,
    WorkspaceSessionMigrationSeed,
  ],
  exports: [
    WorkspaceLineageService,
    ConversationWorkspaceResolverService,
    WorkspaceGitService,
    TaskRevisionRepository,
    WorkspaceSessionRepository,
    WorkspaceSessionGitQueueService,
  ],
})
export class WorkspaceLineagesModule {}
