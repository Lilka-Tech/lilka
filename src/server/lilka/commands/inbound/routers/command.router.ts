import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CopyCommandToProjectUseCase } from '@/server/lilka/commands/application/use-cases/copy-command-to-project.use-case';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { CommandEntity } from '../../domain/entities/command.entity';
import { CreateCommandUseCase } from '../../domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '../../domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '../../domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '../../domain/use-cases/query-commands.use-case';
import { UpdateCommandUseCase } from '../../domain/use-cases/update-command.use-case';
import {
  CommandListResponseSchema,
  CommandResponseSchema,
  type CopyCommandToProjectInput,
  CopyCommandToProjectSchema,
  type CreateCommandInput,
  CreateCommandSchema,
  type DeleteCommandInput,
  DeleteCommandSchema,
  type QueryCommandByIdInput,
  QueryCommandByIdSchema,
  type QueryCommandsInput,
  QueryCommandsSchema,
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
    private readonly createCommandUseCase: CreateCommandUseCase,
    private readonly updateCommandUseCase: UpdateCommandUseCase,
    private readonly deleteCommandUseCase: DeleteCommandUseCase,
    private readonly copyCommandToProjectUseCase: CopyCommandToProjectUseCase,
  ) {}

  @Query({
    input: QueryCommandsSchema,
    output: CommandListResponseSchema,
  })
  async queryCommands(@Input() input: QueryCommandsInput): Promise<CommandEntity[]> {
    this.logger.info(`Querying commands for project ${input.projectId}`);

    return await this.queryCommandsUseCase.execute(input.projectId);
  }

  @Query({
    input: QueryCommandByIdSchema,
    output: CommandResponseSchema,
  })
  async queryCommandById(@Input() input: QueryCommandByIdInput): Promise<CommandEntity> {
    this.logger.info(`Querying command with id ${input.id}`);

    return await this.queryCommandByIdUseCase.execute(input.projectId, input.id);
  }

  @Mutation({
    input: CreateCommandSchema,
    output: CommandResponseSchema,
  })
  async createCommand(@Input() input: CreateCommandInput): Promise<CommandEntity> {
    this.logger.info(`Creating command with name ${input.name}`);

    return await this.createCommandUseCase.execute(input).catch(throwDomainError);
  }

  @Mutation({
    input: UpdateCommandSchema,
    output: CommandResponseSchema,
  })
  async updateCommand(@Input() input: UpdateCommandInput): Promise<CommandEntity> {
    this.logger.info(`Updating command with id ${input.id}`);

    const { id, projectId, ...data } = input;
    return await this.updateCommandUseCase.execute(projectId, id, data).catch(throwDomainError);
  }

  @Mutation({
    input: DeleteCommandSchema,
    output: CommandResponseSchema,
  })
  async deleteCommand(@Input() input: DeleteCommandInput): Promise<CommandEntity> {
    this.logger.info(`Deleting command with id ${input.id}`);

    return await this.deleteCommandUseCase.execute(input.projectId, input.id);
  }

  @Mutation({
    input: CopyCommandToProjectSchema,
    output: CommandResponseSchema,
  })
  async copyCommandToProject(@Input() input: CopyCommandToProjectInput): Promise<CommandEntity> {
    this.logger.info(`Copying command ${input.commandId} to project ${input.targetProjectId}`);

    return await this.copyCommandToProjectUseCase.execute(input.sourceProjectId, input.commandId, input.targetProjectId);
  }
}
