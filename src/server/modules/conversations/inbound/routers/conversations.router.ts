import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  MutationCreateConversationInput,
  MutationCreateConversationOutput,
  QueryConversationByIdInput,
  QueryConversationByIdOutput,
  QueryConversationsOutput,
} from '@/server/modules/conversations/inbound/dtos/conversations.dtos';
import { ConversationsService } from '../../domain/services/conversations.service';

@Router()
export class ConversationsRouter {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Query({
    output: QueryConversationsOutput,
  })
  queryConversations() {
    return this.conversationsService.queryConversations();
  }

  @Query({
    input: QueryConversationByIdInput,
    output: QueryConversationByIdOutput,
  })
  queryConversationById(@Input() id: string) {
    return this.conversationsService.queryConversationById(id);
  }

  @Mutation({
    input: MutationCreateConversationInput,
    output: MutationCreateConversationOutput,
  })
  createConversation() {
    return this.conversationsService.createConversation({});
  }
}
