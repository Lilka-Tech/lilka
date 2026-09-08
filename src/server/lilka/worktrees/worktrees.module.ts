import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  ProjectWorkspaceBundleEntity,
  ProjectWorkspaceLineageEntity,
  ProjectWorkspacePromotionEntity,
  ProjectWorkspaceRevisionEntity,
  ProjectWorkspaceRevisionSetEntity,
} from '@/server/lilka/projects/domain/entities/project-workspace.entity';
import { ProjectWorkspaceSnapshotRepository } from '@/server/lilka/projects/domain/repositories/project-workspace-snapshot.repository';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { DiffParserService } from './domain/services/diff-parser.service';
import { WorktreeService } from './domain/services/worktree.service';
import { WorktreeRouter } from './inbound/routers/worktree.router';
import { WorktreeMigrationSeed } from './outbound/seed/worktree-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProjectEntity,
      ConversationEntity,
      TaskEntity,
      ProjectWorkspaceBundleEntity,
      ProjectWorkspaceLineageEntity,
      ProjectWorkspacePromotionEntity,
      ProjectWorkspaceRevisionEntity,
      ProjectWorkspaceRevisionSetEntity,
    ]),
  ],
  providers: [DiffParserService, WorktreeService, WorktreeRouter, WorktreeMigrationSeed, ProjectWorkspaceSnapshotRepository],
  exports: [WorktreeService],
})
export class WorktreesModule {}
