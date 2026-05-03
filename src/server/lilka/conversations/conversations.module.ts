import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AgentsModule } from '../agents/agents.module';
import { AttachmentsModule } from '../attachments/attachments.module';
import { MessagesModule } from '../messages/messages.module';
import { TasksModule } from '../tasks/tasks.module';
import { UserProfileModule } from '../user-profile/user-profile.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { AgentLookupContract } from './domain/contracts/agent-lookup.contract';
import { AttachmentReaderContract } from './domain/contracts/attachment-reader.contract';
import { MessageStreamerContract } from './domain/contracts/message-streamer.contract';
import { TaskOrchestratorContract } from './domain/contracts/task-orchestrator.contract';
import { UserProfileLookupContract } from './domain/contracts/user-profile-lookup.contract';
import { UserSettingsLookupContract } from './domain/contracts/user-settings-lookup.contract';
import { ConversationEntity } from './domain/entities/conversation.entity';
import { ConversationShareEntity } from './domain/entities/conversation-share.entity';
import { ConversationShareForkAttemptEntity } from './domain/entities/conversation-share-fork-attempt.entity';
import { ConversationRepository } from './domain/repositories/conversation.repository';
import { ConversationShareRepository } from './domain/repositories/conversation-share.repository';
import { AppendMessageUseCase } from './domain/use-cases/append-message.use-case';
import { CreateConversationUseCase } from './domain/use-cases/create-conversation.use-case';
import { CreateShareLinkUseCase } from './domain/use-cases/create-share-link.use-case';
import { DeleteConversationUseCase } from './domain/use-cases/delete-conversation.use-case';
import { ForkFromShareUseCase } from './domain/use-cases/fork-from-share.use-case';
import { QueryConversationByIdUseCase } from './domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from './domain/use-cases/query-conversations.use-case';
import { ResolveShareLinkUseCase } from './domain/use-cases/resolve-share-link.use-case';
import { StreamAssistantReplyUseCase } from './domain/use-cases/stream-assistant-reply.use-case';
import { UpdateConversationUseCase } from './domain/use-cases/update-conversation.use-case';
import { ConversationFormatter } from './inbound/formatters/conversation.formatter';
import { ConversationRouter } from './inbound/routers/conversation.router';
import { AgentLookupAdapter } from './outbound/adapters/agent-lookup.adapter';
import { AttachmentReaderAdapter } from './outbound/adapters/attachment-reader.adapter';
import { MessageStreamerAdapter } from './outbound/adapters/message-streamer.adapter';
import { TaskOrchestratorAdapter } from './outbound/adapters/task-orchestrator.adapter';
import { UserProfileLookupAdapter } from './outbound/adapters/user-profile-lookup.adapter';
import { UserSettingsLookupAdapter } from './outbound/adapters/user-settings-lookup.adapter';

@Module({
  imports: [
    TypeOrmModule.forFeature([ConversationEntity, ConversationShareEntity, ConversationShareForkAttemptEntity]),
    AgentsModule,
    AttachmentsModule,
    UserSettingsModule,
    TasksModule,
    UserProfileModule,
    MessagesModule,
  ],
  providers: [
    ConversationRouter,
    ConversationRepository,
    ConversationShareRepository,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    CreateConversationUseCase,
    UpdateConversationUseCase,
    DeleteConversationUseCase,
    AppendMessageUseCase,
    StreamAssistantReplyUseCase,
    CreateShareLinkUseCase,
    ResolveShareLinkUseCase,
    ForkFromShareUseCase,
    ConversationFormatter,
    DomainErrorMapper,
    { provide: AgentLookupContract, useClass: AgentLookupAdapter },
    { provide: AttachmentReaderContract, useClass: AttachmentReaderAdapter },
    { provide: MessageStreamerContract, useClass: MessageStreamerAdapter },
    { provide: UserSettingsLookupContract, useClass: UserSettingsLookupAdapter },
    { provide: UserProfileLookupContract, useClass: UserProfileLookupAdapter },
    { provide: TaskOrchestratorContract, useClass: TaskOrchestratorAdapter },
  ],
  exports: [
    ConversationRepository,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    CreateConversationUseCase,
    UpdateConversationUseCase,
    DeleteConversationUseCase,
    AppendMessageUseCase,
    StreamAssistantReplyUseCase,
  ],
})
export class ConversationsModule {}
