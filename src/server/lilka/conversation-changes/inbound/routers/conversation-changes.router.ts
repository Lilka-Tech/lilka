import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { GetConversationChangesUseCase } from '../../domain/use-cases/get-conversation-changes.use-case';
import {
  ConversationChangesResponseSchema,
  type QueryConversationChangesInput,
  QueryConversationChangesSchema,
  type QueryTaskChangesInput,
  QueryTaskChangesSchema,
  TaskChangesResponseSchema,
} from '../dtos/conversation-changes.dto';

@Router()
export class ConversationChangesRouter {
  constructor(
    @InjectPinoLogger(ConversationChangesRouter.name)
    private readonly logger: PinoLogger,
    private readonly getConversationChangesUseCase: GetConversationChangesUseCase,
  ) {
    this.logger.setContext(ConversationChangesRouter.name);
  }

  @Query({
    input: QueryConversationChangesSchema,
    output: ConversationChangesResponseSchema,
  })
  async queryConversationChanges(@Input() input: QueryConversationChangesInput) {
    this.logger.info(`Querying conversation changes for conversation=${input.conversationId} project=${input.projectId}`);

    return this.getConversationChangesUseCase.execute(input.conversationId, input.projectId);
  }

  @Query({ input: QueryTaskChangesSchema, output: TaskChangesResponseSchema })
  async queryTaskChanges(@Input() input: QueryTaskChangesInput) {
    return this.getConversationChangesUseCase.executeTask(input.taskId);
  }
}
