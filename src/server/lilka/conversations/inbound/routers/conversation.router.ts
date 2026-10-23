import { QueryConversationCheckpointPageSchema, ConversationCheckpointPageSchema, QueryConversationCheckpointRangeSchema, ConversationCheckpointRangeSchema } from '../dtos/conversation.dto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CreateConversationUseCase } from '../../domain/use-cases/create-conversation.use-case';
import { CreateSideChatUseCase } from '../../domain/use-cases/create-side-chat.use-case';
import { DeleteConversationUseCase } from '../../domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from '../../domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '../../domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from '../../domain/use-cases/update-conversation.use-case';
import {
  ConversationListResponseSchema,
  ConversationResponseSchema,
  type CreateConversationInput,
  CreateConversationSchema,
  type CreateSideChatInput,
  CreateSideChatSchema,
  type DeleteConversationInput,
  DeleteConversationResponseSchema,
  DeleteConversationSchema,
  type QueryConversationByIdInput,
  QueryConversationByIdSchema,
  type QueryConversationsInput,
  QueryConversationsSchema,
  type QuerySideChildrenInput,
  QuerySideChildrenSchema,
  type SetSideChatHistoryAccessInput,
  SetSideChatHistoryAccessSchema,
  type UpdateConversationInput,
  UpdateConversationSchema,
} from '../dtos/conversation.dto';

@Router()
export class ConversationRouter {
  constructor(
    @InjectPinoLogger(ConversationRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryConversationsUseCase: QueryConversationsUseCase,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly createConversationUseCase: CreateConversationUseCase,
    private readonly createSideChatUseCase: CreateSideChatUseCase,
    private readonly updateConversationUseCase: UpdateConversationUseCase,
    private readonly deleteConversationUseCase: DeleteConversationUseCase,
  ) {
    this.logger.setContext(ConversationRouter.name);
  }

  @Query({ input: QueryConversationCheckpointPageSchema, output: ConversationCheckpointPageSchema })
  queryConversationCheckpointPage(@Input() input: { id: string; beforeVersion?: number; limit?: number }) { return this.queryConversationByIdUseCase.checkpointPage(input.id, input.beforeVersion, input.limit); }
  @Query({ input: QueryConversationCheckpointRangeSchema, output: ConversationCheckpointRangeSchema })
  queryConversationCheckpointRange(@Input() input: { id: string; checkpointId: string; field: 'summary' | 'sourceReferences'; offset?: number; limitBytes?: number }) { return this.queryConversationByIdUseCase.checkpointRange(input.id, input.checkpointId, input.field, input.offset, input.limitBytes); }

  @Query({
    input: QueryConversationsSchema,
    output: ConversationListResponseSchema,
  })
  async queryConversations(@Input() input: QueryConversationsInput) {
    this.logger.info(`Querying conversations with options ${JSON.stringify(input)}`);

    return this.queryConversationsUseCase.execute(input.projectId ? { projectId: input.projectId } : undefined);
  }

  @Query({
    input: QueryConversationByIdSchema,
    output: ConversationResponseSchema,
  })
  async queryConversationById(@Input() input: QueryConversationByIdInput) {
    this.logger.info(`Querying conversation with id ${input.id}`);

    return this.queryConversationByIdUseCase.execute(input.id);
  }

  @Mutation({
    input: CreateConversationSchema,
    output: ConversationResponseSchema,
  })
  async createConversation(@Input() input: CreateConversationInput) {
    this.logger.info(`Creating conversation with title ${input.title}`);

    try {
      return await this.createConversationUseCase.execute(input);
    } catch (error) {
      throwConversationMutationError(error);
    }
  }

  @Query({
    input: QuerySideChildrenSchema,
    output: ConversationListResponseSchema,
  })
  async querySideChildren(@Input() input: QuerySideChildrenInput) {
    this.logger.info(`Querying side chats for parent ${input.parentConversationId}`);

    return this.queryConversationsUseCase.querySideChildren(input.parentConversationId);
  }

  @Mutation({
    input: CreateSideChatSchema,
    output: ConversationResponseSchema,
  })
  async createSideChat(@Input() input: CreateSideChatInput) {
    this.logger.info(`Creating side chat from parent ${input.parentConversationId}`);

    try {
      return await this.createSideChatUseCase.execute({
        parentConversationId: input.parentConversationId,
        title: input.title,
        parentHistoryAccess: input.parentHistoryAccess,
      });
    } catch (error) {
      throwConversationMutationError(error);
    }
  }

  @Mutation({
    input: SetSideChatHistoryAccessSchema,
    output: ConversationResponseSchema,
  })
  async setSideChatHistoryAccess(@Input() input: SetSideChatHistoryAccessInput) {
    this.logger.info(`Setting side chat ${input.conversationId} history access to ${input.parentHistoryAccess}`);

    try {
      return await this.createSideChatUseCase.setParentHistoryAccess({
        conversationId: input.conversationId,
        parentHistoryAccess: input.parentHistoryAccess,
      });
    } catch (error) {
      throwConversationMutationError(error);
    }
  }

  @Mutation({
    input: UpdateConversationSchema,
    output: ConversationResponseSchema,
  })
  async updateConversation(@Input() input: UpdateConversationInput) {
    this.logger.info(`Updating conversation with id ${input.id}`);

    try {
      return await this.updateConversationUseCase.execute(input);
    } catch (error) {
      throwConversationMutationError(error);
    }
  }

  @Mutation({
    input: DeleteConversationSchema,
    output: DeleteConversationResponseSchema,
  })
  async deleteConversation(@Input() input: DeleteConversationInput) {
    this.logger.info(`Deleting conversation with id ${input.id}`);

    try {
      await this.deleteConversationUseCase.execute(input.id);
    } catch (error) {
      throwConversationMutationError(error);
    }

    return { success: true };
  }
}

function throwConversationMutationError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
