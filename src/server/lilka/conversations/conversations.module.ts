import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorktreesModule } from '@/server/lilka/worktrees/worktrees.module';
import { ConversationEntity } from './domain/entities/conversation.entity';
import { ConversationRepository } from './domain/repositories/conversation.repository';
import { ConversationLinkedTaskService } from './domain/services/conversation-linked-task.service';
import { ConversationTargetScopeService } from './domain/services/conversation-target-scope.service';
import { ConversationTransitionService } from './domain/services/conversation-transition.service';
import { CreateConversationUseCase } from './domain/use-cases/create-conversation.use-case';
import { CreateSideChatUseCase } from './domain/use-cases/create-side-chat.use-case';
import { DeleteConversationUseCase } from './domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from './domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from './domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from './domain/use-cases/update-conversation.use-case';
import { ConversationRouter } from './inbound/routers/conversation.router';
import { ConversationRepositoryAdapter } from './outbound/adapters/conversation.repository.adapter';
import { ConversationAcpOptionsMigrationSeed } from './outbound/seed/conversation-acp-options-migration.seed';
import { ConversationMemoryExtractionMigrationSeed } from './outbound/seed/conversation-memory-extraction-migration.seed';
import { ConversationParentMigrationSeed } from './outbound/seed/conversation-parent-migration.seed';
import { ConversationParentHistoryAccessMigrationSeed } from './outbound/seed/conversation-parent-history-access-migration.seed';
import { ConversationPortableMetadataMigrationSeed } from './outbound/seed/conversation-portable-metadata-migration.seed';
import { ConversationTransitionLogMigrationSeed } from './outbound/seed/conversation-transition-log-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([ConversationEntity, TaskEntity, ProjectEntity, AgentEntity, AgencyEntity]),
    ToolsModule,
    WorktreesModule,
    ExecutionTracesModule,
    KnowledgeLabsModule,
    forwardRef(() => MessagesModule),
  ],
  providers: [
    ConversationRouter,
    { provide: ConversationRepository, useClass: ConversationRepositoryAdapter },
    ConversationLinkedTaskService,
    ConversationTargetScopeService,
    ConversationTransitionService,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    CreateConversationUseCase,
    CreateSideChatUseCase,
    UpdateConversationUseCase,
    DeleteConversationUseCase,
    ConversationMemoryExtractionMigrationSeed,
    ConversationAcpOptionsMigrationSeed,
    ConversationParentMigrationSeed,
    ConversationParentHistoryAccessMigrationSeed,
    ConversationTransitionLogMigrationSeed,
    ConversationPortableMetadataMigrationSeed,
  ],
  exports: [
    forwardRef(() => MessagesModule),
    ConversationTargetScopeService,
    ConversationRepository,
    CreateConversationUseCase,
    CreateSideChatUseCase,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    UpdateConversationUseCase,
  ],
})
export class ConversationsModule {}
