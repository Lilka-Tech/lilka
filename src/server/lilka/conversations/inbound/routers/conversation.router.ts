import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type AppendMessageInput,
  type CreateConversationInput,
  MutationAppendMessageInput,
  MutationCreateConversationInput,
  MutationCreateShareLinkInput,
  MutationDeleteConversationInput,
  MutationForkFromShareInput,
  MutationUpdateConversationInput,
  QueryConversationByIdInput,
  QueryConversationsInput,
  QueryResolveShareLinkInput,
  type StreamAssistantReplyInput,
  SubscriptionStreamAssistantReplyInput,
  type UpdateConversationInput,
} from '@/server/lilka/conversations/domain/dtos/conversation.dto';
import { ConversationResponseDto } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { HandleTRPCRoute } from '../../../../shared/helpers/handle-trpc-route.decorator';
import { AppendMessageUseCase } from '../../domain/use-cases/append-message.use-case';
import { CreateConversationUseCase } from '../../domain/use-cases/create-conversation.use-case';
import { CreateShareLinkUseCase } from '../../domain/use-cases/create-share-link.use-case';
import { DeleteConversationUseCase } from '../../domain/use-cases/delete-conversation.use-case';
import { ForkFromShareUseCase } from '../../domain/use-cases/fork-from-share.use-case';
import { QueryConversationByIdUseCase } from '../../domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '../../domain/use-cases/query-conversations.use-case';
import { ResolveShareLinkUseCase } from '../../domain/use-cases/resolve-share-link.use-case';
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
    private readonly createShareLinkUseCase: CreateShareLinkUseCase,
    private readonly resolveShareLinkUseCase: ResolveShareLinkUseCase,
    private readonly forkFromShareUseCase: ForkFromShareUseCase,
    private readonly conversationFormatter: ConversationFormatter,
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {
    this.logger.setContext(ConversationRouter.name);
  }

  @Query({
    input: QueryConversationsInput,
    output: ConversationResponseDto.QueryConversationsOutput,
  })
  @HandleTRPCRoute()
  async queryConversations(@Input() data: { projectId?: string }) {
    const conversations = await this.queryConversationsUseCase.execute(data.projectId ? { projectId: data.projectId } : undefined);
    return this.conversationFormatter.toListResponse(conversations);
  }

  @Query({
    input: QueryConversationByIdInput,
    output: ConversationResponseDto.QueryConversationByIdOutput,
  })
  @HandleTRPCRoute()
  async queryConversationById(@Input() data: { id: string }) {
    const [conversation, convErr] = await this.queryConversationByIdUseCase.execute(data.id);
    if (convErr) throw convErr;
    return conversation ? this.conversationFormatter.toItemResponse(conversation) : null;
  }

  @Mutation({
    input: MutationCreateConversationInput,
    output: ConversationResponseDto.MutationCreateConversationOutput,
  })
  @HandleTRPCRoute()
  async createConversation(@Input() data: CreateConversationInput) {
    const [conversation, convErr] = await this.domainErrorMapper.runMapped(() => this.createConversationUseCase.execute(data));
    if (convErr || !conversation) throw convErr || new Error('Failed to create conversation');
    return this.conversationFormatter.toItemResponse(conversation);
  }

  @Mutation({
    input: MutationUpdateConversationInput,
    output: ConversationResponseDto.MutationUpdateConversationOutput,
  })
  @HandleTRPCRoute()
  async updateConversation(@Input() data: UpdateConversationInput) {
    const conversation = await this.domainErrorMapper.runMapped(() => this.updateConversationUseCase.execute(data));
    return conversation ? this.conversationFormatter.toItemResponse(conversation) : null;
  }

  @Mutation({
    input: MutationDeleteConversationInput,
    output: ConversationResponseDto.MutationDeleteConversationOutput,
  })
  @HandleTRPCRoute()
  async deleteConversation(@Input() data: { id: string }) {
    await this.domainErrorMapper.runMapped(() => this.deleteConversationUseCase.execute(data.id));
    return { success: true };
  }

  @Mutation({
    input: MutationAppendMessageInput,
    output: ConversationResponseDto.MutationAppendMessageOutput,
  })
  @HandleTRPCRoute()
  async appendMessage(@Input() data: AppendMessageInput) {
    const conversation = await this.domainErrorMapper.runMapped(() => this.appendMessageUseCase.execute(data));
    return this.conversationFormatter.toItemResponse(conversation);
  }

  @Mutation({
    input: MutationCreateShareLinkInput,
    output: ConversationResponseDto.MutationCreateShareLinkOutput,
  })
  @HandleTRPCRoute()
  async createShareLink(@Input() data: { conversationId: string; ttlDays?: number }) {
    return this.domainErrorMapper.runMapped(() => this.createShareLinkUseCase.execute(data));
  }

  @Query({
    input: QueryResolveShareLinkInput,
    output: ConversationResponseDto.QueryResolveShareLinkOutput,
  })
  @HandleTRPCRoute()
  async resolveShareLink(@Input() data: { token: string; cursor?: number; limit?: number }) {
    const share = await this.resolveShareLinkUseCase.execute(data.token);
    const cursor = data.cursor ?? 0;
    const limit = data.limit ?? 100;
    const messages = share.messagesSnapshot.slice(cursor, cursor + limit);
    return {
      title: share.title,
      kind: share.kind,
      targetId: share.targetId,
      messages,
      nextCursor: cursor + limit < share.messagesSnapshot.length ? cursor + limit : null,
      totalMessages: share.messagesSnapshot.length,
      expiresAt: share.expiresAt,
    };
  }

  @Mutation({
    input: MutationForkFromShareInput,
    output: ConversationResponseDto.MutationForkFromShareOutput,
  })
  @HandleTRPCRoute()
  async forkFromShare(@Input() data: { token: string; requesterIp?: string }) {
    return this.forkFromShareUseCase.execute(data.token, data.requesterIp);
  }

  @Subscription({
    input: SubscriptionStreamAssistantReplyInput,
  })
  async *streamAssistantReply(@Input() data: StreamAssistantReplyInput) {
    this.logger.info(`input=${JSON.stringify({ conversationId: data.conversationId })}`);
    yield* this.streamAssistantReplyUseCase.execute(data);
    this.logger.info('completed');
  }
}
