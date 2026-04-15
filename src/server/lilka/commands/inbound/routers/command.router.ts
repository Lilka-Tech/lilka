import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateCommandInput,
  MutationCreateCommandInput,
  MutationDeleteCommandInput,
  MutationUpdateCommandInput,
  QueryCommandByIdInput,
  QueryCommandsByAgentInput,
  type UpdateCommandInput,
} from '@/server/lilka/commands/domain/dtos/command.dto';
import { CommandResponseDto } from '@/server/lilka/commands/inbound/response-dtos/command.response-dto';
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
    output: CommandResponseDto.QueryCommandsOutput,
  })
  async queryCommands() {
    const commands = await this.queryCommandsUseCase.execute();
    return this.commandFormatter.toCommandListResponse(commands);
  }

  @Query({
    input: QueryCommandByIdInput,
    output: CommandResponseDto.QueryCommandByIdOutput,
  })
  async queryCommandById(@Input() id: string) {
    const command = await this.queryCommandByIdUseCase.execute(id);
    return command ? this.commandFormatter.toCommandResponse(command) : null;
  }

  @Query({
    input: QueryCommandsByAgentInput,
    output: CommandResponseDto.QueryCommandsByAgentOutput,
  })
  async queryCommandsByAgent(@Input() agentId: string) {
    const commands = await this.queryCommandsByAgentUseCase.execute(agentId);
    return this.commandFormatter.toCommandListResponse(commands);
  }

  @Mutation({
    input: MutationCreateCommandInput,
    output: CommandResponseDto.MutationCreateCommandOutput,
  })
  async createCommand(@Input() data: CreateCommandInput) {
    const command = await this.createCommandUseCase.execute(data);
    return this.commandFormatter.toCommandResponse(command);
  }

  @Mutation({
    input: MutationUpdateCommandInput,
    output: CommandResponseDto.MutationUpdateCommandOutput,
  })
  async updateCommand(@Input() data: UpdateCommandInput) {
    const command = await this.updateCommandUseCase.execute(data);
    return command ? this.commandFormatter.toCommandResponse(command) : null;
  }

  @Mutation({
    input: MutationDeleteCommandInput,
    output: CommandResponseDto.MutationDeleteCommandOutput,
  })
  async deleteCommand(@Input() id: string) {
    await this.deleteCommandUseCase.execute(id);
  }
}
