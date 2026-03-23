import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  MutationCreateConversation,
  QueryConversationById,
  QueryConversations,
} from '@/server/modules/conversations/inbound/dtos/conversations.dtos';
import { ConversationsService } from '../../domain/services/conversations.service';

@Router()
export class ConversationsRouter {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Query({
    output: QueryConversations.output,
  })
  queryConversations() {
    return this.conversationsService.queryConversations();
  }

  @Query({
    input: QueryConversationById.input,
    output: QueryConversationById.output,
  })
  queryConversationById(@Input() id: string) {
    return this.conversationsService.queryConversationById(id);
  }

  @Mutation({
    input: MutationCreateConversation.input,
    output: MutationCreateConversation.output,
  })
  createConversation() {
    return this.conversationsService.createConversation({});
  }
}
