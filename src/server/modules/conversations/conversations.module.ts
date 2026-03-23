import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from './domain/entities/conversation.entity';
import { ConversationsService } from './domain/services/conversations.service';
import { ConversationsRouter } from './inbound/routers/conversations.router';

@Module({
  imports: [TypeOrmModule.forFeature([ConversationEntity])],

  providers: [ConversationsRouter, ConversationsService],
})
export class ConversationsModule {}
