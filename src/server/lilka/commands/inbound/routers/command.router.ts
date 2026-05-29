import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CommandEntity } from '../../domain/entities/command.entity';
import { CreateCommandUseCase } from '../../domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '../../domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '../../domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '../../domain/use-cases/query-commands.use-case';
import { QueryCommandsByAgentIdUseCase } from '../../domain/use-cases/query-commands-by-agent-id.use-case';
import { UpdateCommandUseCase } from '../../domain/use-cases/update-command.use-case';
import {
  CommandListResponseSchema,
  CommandResponseSchema,
  type CreateCommandInput,
  CreateCommandSchema,
  type DeleteCommandInput,
  DeleteCommandSchema,
  type QueryCommandByIdInput,
  QueryCommandByIdSchema,
  type QueryCommandsByAgentInput,
  QueryCommandsByAgentSchema,
  type UpdateCommandInput,
  UpdateCommandSchema,
} from '../dtos/command.dto';

@Router()
export class CommandRouter {
  constructor(
    @InjectPinoLogger(CommandRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryCommandsUseCase: QueryCommandsUseCase,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
    private readonly queryCommandsByAgentIdUseCase: QueryCommandsByAgentIdUseCase,
    private readonly createCommandUseCase: CreateCommandUseCase,
    private readonly updateCommandUseCase: UpdateCommandUseCase,
    private readonly deleteCommandUseCase: DeleteCommandUseCase,
  ) {}

  @Query({
    output: CommandListResponseSchema,
  })
  async queryCommands(): Promise<CommandEntity[]> {
    this.logger.info('Querying commands');

    return await this.queryCommandsUseCase.execute();
  }

  @Query({
    input: QueryCommandByIdSchema,
    output: CommandResponseSchema,
  })
  async queryCommandById(@Input() input: QueryCommandByIdInput): Promise<CommandEntity> {
    this.logger.info(`Querying command with id ${input.id}`);

    return await this.queryCommandByIdUseCase.execute(input.id);
  }

  @Query({
    input: QueryCommandsByAgentSchema,
    output: CommandListResponseSchema,
  })
  async queryCommandsByAgent(@Input() input: QueryCommandsByAgentInput): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands with agent id ${input.agentId}`);

    return await this.queryCommandsByAgentIdUseCase.execute(input.agentId);
  }

  @Mutation({
    input: CreateCommandSchema,
    output: CommandResponseSchema,
  })
  async createCommand(@Input() input: CreateCommandInput): Promise<CommandEntity> {
    this.logger.info(`Creating command with name ${input.name}`);

    return await this.createCommandUseCase.execute(input);
  }

  @Mutation({
    input: UpdateCommandSchema,
    output: CommandResponseSchema,
  })
  async updateCommand(@Input() input: UpdateCommandInput): Promise<CommandEntity> {
    this.logger.info(`Updating command with id ${input.id}`);

    const { id, ...data } = input;
    return await this.updateCommandUseCase.execute(id, data);
  }

  @Mutation({
    input: DeleteCommandSchema,
    output: CommandResponseSchema,
  })
  async deleteCommand(@Input() input: DeleteCommandInput): Promise<CommandEntity> {
    this.logger.info(`Deleting command with id ${input.id}`);

    return await this.deleteCommandUseCase.execute(input.id);
  }
}
