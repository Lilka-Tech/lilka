import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WorktreeService } from './domain/services/worktree.service';
import { DiffParserService } from './domain/services/diff-parser.service';
import { WorktreeRouter } from './inbound/routers/worktree.router';
import { WorktreeMigrationSeed } from './outbound/seed/worktree-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectEntity, ConversationEntity, TaskEntity])],
  providers: [DiffParserService, WorktreeService, WorktreeRouter, WorktreeMigrationSeed],
  exports: [WorktreeService],
})
export class WorktreesModule {}
