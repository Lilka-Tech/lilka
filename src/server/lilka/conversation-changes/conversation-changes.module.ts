import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceLineagesModule } from '@/server/lilka/workspace-lineages/workspace-lineages.module';
import { DiffParserService } from './domain/services/diff-parser.service';
import { GetConversationChangesUseCase } from './domain/use-cases/get-conversation-changes.use-case';
import { ConversationChangesRouter } from './inbound/routers/conversation-changes.router';

@Module({
  imports: [TypeOrmModule.forFeature([ConversationEntity, ProjectEntity]), ToolsModule, WorkspaceLineagesModule],
  providers: [ConversationChangesRouter, DiffParserService, GetConversationChangesUseCase],
  exports: [GetConversationChangesUseCase],
})
export class ConversationChangesModule {}
