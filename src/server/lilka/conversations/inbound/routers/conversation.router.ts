import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { AppendConversationMessageUseCase } from '../../domain/use-cases/append-conversation-message.use-case';
import { CreateConversationUseCase } from '../../domain/use-cases/create-conversation.use-case';
import { DeleteConversationUseCase } from '../../domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from '../../domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '../../domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from '../../domain/use-cases/update-conversation.use-case';
import {
  type AppendConversationMessageInput,
  AppendConversationMessageSchema,
  ConversationListResponseSchema,
  ConversationResponseSchema,
  type CreateConversationInput,
  CreateConversationSchema,
  type DeleteConversationInput,
  DeleteConversationResponseSchema,
  DeleteConversationSchema,
  type QueryConversationByIdInput,
  QueryConversationByIdSchema,
  type QueryConversationsInput,
  QueryConversationsSchema,
  type UpdateConversationInput,
  UpdateConversationSchema,
} from '../dtos/conversation.dto';

@Router({ alias: 'conversationRouter' })
export class ConversationRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryConversationsUseCase: QueryConversationsUseCase,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly createConversationUseCase: CreateConversationUseCase,
    private readonly updateConversationUseCase: UpdateConversationUseCase,
    private readonly deleteConversationUseCase: DeleteConversationUseCase,
    private readonly appendConversationMessageUseCase: AppendConversationMessageUseCase,
  ) {
    this.logger.setContext(ConversationRouter.name);
  }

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

    return this.createConversationUseCase.execute(input);
  }

  @Mutation({
    input: UpdateConversationSchema,
    output: ConversationResponseSchema,
  })
  async updateConversation(@Input() input: UpdateConversationInput) {
    this.logger.info(`Updating conversation with id ${input.id}`);

    return this.updateConversationUseCase.execute(input);
  }

  @Mutation({
    input: DeleteConversationSchema,
    output: DeleteConversationResponseSchema,
  })
  async deleteConversation(@Input() input: DeleteConversationInput) {
    this.logger.info(`Deleting conversation with id ${input.id}`);

    await this.deleteConversationUseCase.execute(input.id);

    return { success: true };
  }

  @Mutation({
    input: AppendConversationMessageSchema,
    output: ConversationResponseSchema,
  })
  async appendConversationMessage(@Input() input: AppendConversationMessageInput) {
    this.logger.info(`Appending message to conversation ${input.conversationId}`);

    return this.appendConversationMessageUseCase.execute(input.conversationId, input.input, input.output);
  }
}
