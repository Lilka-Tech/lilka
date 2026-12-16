import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { parseChatMarkdown } from '@/server/shared/dotagents';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { CreateConversationUseCase } from '../../domain/use-cases/create-conversation.use-case';
import { CreateSideChatUseCase } from '../../domain/use-cases/create-side-chat.use-case';
import { DeleteConversationUseCase } from '../../domain/use-cases/delete-conversation.use-case';
import { QueryConversationByIdUseCase } from '../../domain/use-cases/query-conversation-by-id.use-case';
import { QueryConversationsUseCase } from '../../domain/use-cases/query-conversations.use-case';
import { UpdateConversationUseCase } from '../../domain/use-cases/update-conversation.use-case';
import {
  ConversationCheckpointPageSchema,
  ConversationCheckpointRangeSchema,
  ConversationListResponseSchema,
  ConversationResponseSchema,
  type CreateConversationInput,
  CreateConversationSchema,
  type CreateSideChatInput,
  CreateSideChatSchema,
  type DeleteConversationInput,
  DeleteConversationResponseSchema,
  DeleteConversationSchema,
  ImportConversationMarkdownSchema,
  type QueryConversationByIdInput,
  QueryConversationByIdSchema,
  QueryConversationCheckpointPageSchema,
  QueryConversationCheckpointRangeSchema,
  type QueryConversationsInput,
  QueryConversationsSchema,
  type QuerySideChildrenInput,
  QuerySideChildrenSchema,
  type SetSideChatHistoryAccessInput,
  SetSideChatHistoryAccessSchema,
  type TakeOverSubagentInput,
  TakeOverSubagentSchema,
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
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.logger.setContext(ConversationRouter.name);
  }

  @Query({ input: QueryConversationCheckpointPageSchema, output: ConversationCheckpointPageSchema })
  queryConversationCheckpointPage(@Input() input: { id: string; beforeVersion?: number; limit?: number }) {
    return this.queryConversationByIdUseCase.checkpointPage(input.id, input.beforeVersion, input.limit);
  }
  @Query({ input: QueryConversationCheckpointRangeSchema, output: ConversationCheckpointRangeSchema })
  queryConversationCheckpointRange(
    @Input() input: { id: string; checkpointId: string; field: 'summary' | 'sourceReferences'; offset?: number; limitBytes?: number },
  ) {
    return this.queryConversationByIdUseCase.checkpointRange(input.id, input.checkpointId, input.field, input.offset, input.limitBytes);
  }

  @Query({
    input: QueryConversationsSchema,
    output: ConversationListResponseSchema,
  })
  async queryConversations(@Input() input: QueryConversationsInput) {
    this.logger.info(`Querying conversations with options ${JSON.stringify(input)}`);

    return this.queryConversationsUseCase.execute({
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.scope ? { scope: input.scope } : {}),
    });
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
    input: ImportConversationMarkdownSchema,
    output: ConversationResponseSchema,
  })
  async importConversationMarkdown(@Input() input: z.infer<typeof ImportConversationMarkdownSchema>) {
    if (!input.markdown.trim()) throw new BadRequestException('Markdown content is required.');
    const document = parseChatMarkdown(input.markdown, {
      fallbackTitle: input.title ?? input.filename ?? 'Imported chat',
      fallbackTimestamp: new Date().toISOString(),
    });
    const frontmatter = document.frontmatter;
    const kind = Object.values(ConversationKind).includes(input.kind as ConversationKind) ? (input.kind as ConversationKind) : frontmatter.kind;
    const surface = Object.values(ConversationSurface).includes(input.surface as ConversationSurface)
      ? (input.surface as ConversationSurface)
      : frontmatter.surface;
    const conversation = await this.createConversationUseCase.execute({
      title: (input.title?.trim() || frontmatter.title || input.filename?.replace(/\.[^.]+$/, '') || 'Imported chat').slice(0, 200),
      kind,
      surface,
      targetId: (input.targetId ?? null) as never,
      targetName: input.targetName ?? null,
      projectId: (input.projectId ?? null) as never,
    });
    const messages = (document.messages ?? []).filter((event): event is Extract<typeof event, { op: 'message' }> => event.op === 'message');
    if (messages.length > 0) {
      await serializeDataSourceWrite(this.dataSource, () =>
        this.dataSource.transaction(async (manager) => {
          await manager.getRepository(MessageEntity).save(
            messages.map((message) =>
              manager.getRepository(MessageEntity).create({
                conversationId: conversation.id,
                role: message.role,
                content: message.content as never,
                authorName: message.author ?? null,
                lifecycleStatus: message.lifecycle,
                createdAt: new Date(message.created_at),
                ...(message.completed_at ? { completedAt: new Date(message.completed_at) } : {}),
                ...(message.failed_at ? { failedAt: new Date(message.failed_at) } : {}),
                ...(message.cancelled_at ? { cancelledAt: new Date(message.cancelled_at) } : {}),
                ...(message.output ? { output: message.output } : {}),
                ...(message.input ? { input: message.input } : {}),
              }),
            ),
          );
        }),
      );
    }
    return this.queryConversationByIdUseCase.execute(conversation.id);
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
    input: TakeOverSubagentSchema,
    output: ConversationResponseSchema,
  })
  async takeOverSubagent(@Input() input: TakeOverSubagentInput) {
    this.logger.info(`Taking user control of subagent ${input.conversationId}`);

    try {
      return await this.createSideChatUseCase.takeOverSubagent(input.conversationId);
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
