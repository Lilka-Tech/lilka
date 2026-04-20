import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type AppendMessageInput,
  type CreateConversationInput,
  MutationAppendMessageInput,
  MutationCreateConversationInput,
  MutationDeleteConversationInput,
  MutationUpdateConversationInput,
  QueryConversationByIdInput,
  type StreamAssistantReplyInput,
  SubscriptionStreamAssistantReplyInput,
  type UpdateConversationInput,
} from '@/server/lilka/conversations/domain/dtos/conversation.dto';
import { ConversationResponseDto } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AppendMessageUseCase } from '../../domain/use-cases/append-message.use-case';
import { CreateConversationUseCase } from '../../domain/use-cases/create-conversation.use-case';
import { DeleteConversationUseCase } from '../../domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from '../../domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '../../domain/use-cases/query-conversations.use-case';
import { StreamAssistantReplyUseCase } from '../../domain/use-cases/stream-assistant-reply.use-case';
import { UpdateConversationUseCase } from '../../domain/use-cases/update-conversation.use-case';
import { ConversationFormatter } from '../formatters/conversation.formatter';

@Router({ alias: 'conversationRouter' })
export class ConversationRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryConversationsUseCase: QueryConversationsUseCase,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly createConversationUseCase: CreateConversationUseCase,
    private readonly updateConversationUseCase: UpdateConversationUseCase,
    private readonly deleteConversationUseCase: DeleteConversationUseCase,
    private readonly appendMessageUseCase: AppendMessageUseCase,
    private readonly streamAssistantReplyUseCase: StreamAssistantReplyUseCase,
    private readonly conversationFormatter: ConversationFormatter,
    @Inject(DomainErrorMapper) private readonly domainErrorMapper: DomainErrorMapper,
  ) {
    this.logger.setContext(ConversationRouter.name);
  }

  @Query({
    output: ConversationResponseDto.QueryConversationsOutput,
  })
  async queryConversations() {
    this.logger.info(`input={}`);
    try {
      const conversations = await this.queryConversationsUseCase.execute();
      const result = this.conversationFormatter.toListResponse(conversations);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryConversationByIdInput,
    output: ConversationResponseDto.QueryConversationByIdOutput,
  })
  async queryConversationById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const conversation = await this.queryConversationByIdUseCase.execute(data.id);
      const result = conversation ? this.conversationFormatter.toItemResponse(conversation) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      // Stack trace is required to diagnose the intermittent 500 reported in
      // docs/qa/frontend-report-2026-04-20.md §8 on the first read after create.
      const stack = err instanceof Error ? err.stack : undefined;
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)} stack=${stack ?? '<none>'}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateConversationInput,
    output: ConversationResponseDto.MutationCreateConversationOutput,
  })
  async createConversation(@Input() data: CreateConversationInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const conversation = await this.domainErrorMapper.runMapped(() => this.createConversationUseCase.execute(data));
      const result = this.conversationFormatter.toItemResponse(conversation);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateConversationInput,
    output: ConversationResponseDto.MutationUpdateConversationOutput,
  })
  async updateConversation(@Input() data: UpdateConversationInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const conversation = await this.domainErrorMapper.runMapped(() => this.updateConversationUseCase.execute(data));
      const result = conversation ? this.conversationFormatter.toItemResponse(conversation) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteConversationInput,
    output: ConversationResponseDto.MutationDeleteConversationOutput,
  })
  async deleteConversation(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.domainErrorMapper.runMapped(() => this.deleteConversationUseCase.execute(data.id));
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationAppendMessageInput,
    output: ConversationResponseDto.MutationAppendMessageOutput,
  })
  async appendMessage(@Input() data: AppendMessageInput) {
    this.logger.info(`input=${JSON.stringify({ conversationId: data.conversationId, role: data.message.role })}`);
    try {
      const conversation = await this.domainErrorMapper.runMapped(() => this.appendMessageUseCase.execute(data));
      const result = this.conversationFormatter.toItemResponse(conversation);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Subscription({
    input: SubscriptionStreamAssistantReplyInput,
  })
  async *streamAssistantReply(@Input() data: StreamAssistantReplyInput) {
    this.logger.info(`input=${JSON.stringify({ conversationId: data.conversationId })}`);
    try {
      yield* this.streamAssistantReplyUseCase.execute(data);
      this.logger.info('completed');
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
