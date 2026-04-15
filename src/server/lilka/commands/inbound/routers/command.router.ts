import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateCommandInput,
  MutationCreateCommandInput,
  MutationCreateCommandOutput,
  MutationDeleteCommandInput,
  MutationDeleteCommandOutput,
  MutationUpdateCommandInput,
  MutationUpdateCommandOutput,
  QueryCommandByIdInput,
  QueryCommandByIdOutput,
  QueryCommandsByAgentInput,
  QueryCommandsByAgentOutput,
  QueryCommandsOutput,
  type UpdateCommandInput,
} from '@/server/lilka/commands/domain/dtos/command.dto';
import { CreateCommandUseCase } from '../../domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '../../domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '../../domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '../../domain/use-cases/query-commands.use-case';
import { QueryCommandsByAgentUseCase } from '../../domain/use-cases/query-commands-by-agent.use-case';
import { UpdateCommandUseCase } from '../../domain/use-cases/update-command.use-case';
import { CommandFormatter } from '../formatters/command.formatter';

@Router({ alias: 'commandRouter' })
export class CommandRouter {
  constructor(
    private readonly queryCommandsUseCase: QueryCommandsUseCase,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
    private readonly queryCommandsByAgentUseCase: QueryCommandsByAgentUseCase,
    private readonly createCommandUseCase: CreateCommandUseCase,
    private readonly updateCommandUseCase: UpdateCommandUseCase,
    private readonly deleteCommandUseCase: DeleteCommandUseCase,
    private readonly commandFormatter: CommandFormatter,
  ) {}

  @Query({
    output: QueryCommandsOutput,
  })
  async queryCommands() {
    const commands = await this.queryCommandsUseCase.execute();
    return this.commandFormatter.toDtoList(commands);
  }

  @Query({
    input: QueryCommandByIdInput,
    output: QueryCommandByIdOutput,
  })
  async queryCommandById(@Input() id: string) {
    const command = await this.queryCommandByIdUseCase.execute(id);
    return command ? this.commandFormatter.toDto(command) : null;
  }

  @Query({
    input: QueryCommandsByAgentInput,
    output: QueryCommandsByAgentOutput,
  })
  async queryCommandsByAgent(@Input() agentId: string) {
    const commands = await this.queryCommandsByAgentUseCase.execute(agentId);
    return this.commandFormatter.toDtoList(commands);
  }

  @Mutation({
    input: MutationCreateCommandInput,
    output: MutationCreateCommandOutput,
  })
  async createCommand(@Input() data: CreateCommandInput) {
    const command = await this.createCommandUseCase.execute(data);
    return this.commandFormatter.toDto(command);
  }

  @Mutation({
    input: MutationUpdateCommandInput,
    output: MutationUpdateCommandOutput,
  })
  async updateCommand(@Input() data: UpdateCommandInput) {
    const command = await this.updateCommandUseCase.execute(data);
    return command ? this.commandFormatter.toDto(command) : null;
  }

  @Mutation({
    input: MutationDeleteCommandInput,
    output: MutationDeleteCommandOutput,
  })
  async deleteCommand(@Input() id: string) {
    await this.deleteCommandUseCase.execute(id);
  }
}
