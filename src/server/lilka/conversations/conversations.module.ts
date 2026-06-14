import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from './domain/entities/conversation.entity';
import { ConversationRepository } from './domain/repositories/conversation.repository';
import { CreateConversationUseCase } from './domain/use-cases/create-conversation.use-case';
import { DeleteConversationUseCase } from './domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from './domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from './domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from './domain/use-cases/update-conversation.use-case';
import { ConversationRouter } from './inbound/routers/conversation.router';

@Module({
  imports: [TypeOrmModule.forFeature([ConversationEntity])],
  providers: [
    ConversationRouter,
    ConversationRepository,
    QueryConversationsUseCase,
    QueryConversationByIdUseCase,
    CreateConversationUseCase,
    UpdateConversationUseCase,
    DeleteConversationUseCase,
  ],
  exports: [ConversationRepository, CreateConversationUseCase, QueryConversationsUseCase, QueryConversationByIdUseCase, UpdateConversationUseCase],
})
export class ConversationsModule {}
