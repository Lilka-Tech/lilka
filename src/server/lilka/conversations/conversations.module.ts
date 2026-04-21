import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AgentsModule } from '../agents/agents.module';
import { TasksModule } from '../tasks/tasks.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { ConversationEntity } from './domain/entities/conversation.entity';
import { ConversationRepository } from './domain/repositories/conversation.repository';
import { AppendMessageUseCase } from './domain/use-cases/append-message.use-case';
import { CreateConversationUseCase } from './domain/use-cases/create-conversation.use-case';
import { DeleteConversationUseCase } from './domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from './domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from './domain/use-cases/query-conversations.use-case';
import { StreamAssistantReplyUseCase } from './domain/use-cases/stream-assistant-reply.use-case';
import { UpdateConversationUseCase } from './domain/use-cases/update-conversation.use-case';
import { ConversationFormatter } from './inbound/formatters/conversation.formatter';
import { ConversationRouter } from './inbound/routers/conversation.router';

@Module({
  imports: [TypeOrmModule.forFeature([ConversationEntity]), AgentsModule, UserSettingsModule, TasksModule],
  providers: [
    ConversationRouter,
    ConversationRepository,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    CreateConversationUseCase,
    UpdateConversationUseCase,
    DeleteConversationUseCase,
    AppendMessageUseCase,
    StreamAssistantReplyUseCase,
    ConversationFormatter,
    DomainErrorMapper,
  ],
  exports: [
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
