// nestjs-doctor-ignore-file architecture/no-circular-module-deps
import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { HomeDotAgentsConversationService } from './application/services/home-dotagents-conversation.service';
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

@Module({
  imports: [
    TypeOrmModule.forFeature([ConversationEntity, MessageEntity, TaskEntity, ProjectEntity, AgentEntity, AgencyEntity]),
    ToolsModule,
    forwardRef(() => ProjectsModule),
    KnowledgeLabsModule,
    forwardRef(() => MessagesModule),
  ],
  providers: [
    ConversationRouter,
    { provide: ConversationRepository, useClass: ConversationRepositoryAdapter },
    ConversationLinkedTaskService,
    ConversationTargetScopeService,
    ConversationTransitionService,
    HomeDotAgentsConversationService,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    CreateConversationUseCase,
    CreateSideChatUseCase,
    UpdateConversationUseCase,
    DeleteConversationUseCase,
  ],
  exports: [
    forwardRef(() => MessagesModule),
    ConversationTargetScopeService,
    HomeDotAgentsConversationService,
    ConversationRepository,
    CreateConversationUseCase,
    CreateSideChatUseCase,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    UpdateConversationUseCase,
  ],
})
export class ConversationsModule {}
