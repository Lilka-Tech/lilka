import { Inject } from '@nestjs/common';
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
import { CommandService } from '../../domain/services/command.service';
import { CommandFormatter } from '../formatters/command.formatter';

@Router({ alias: 'commandRouter' })
export class CommandRouter {
  constructor(
    @Inject(CommandService) private readonly commandService: CommandService,
    private readonly commandFormatter: CommandFormatter,
  ) {}

  @Query({
    output: QueryCommandsOutput,
  })
  async queryCommands() {
    const commands = await this.commandService.queryCommands();
    return this.commandFormatter.toDtoList(commands);
  }

  @Query({
    input: QueryCommandByIdInput,
    output: QueryCommandByIdOutput,
  })
  async queryCommandById(@Input() id: string) {
    const command = await this.commandService.queryCommandById(id);
    return command ? this.commandFormatter.toDto(command) : null;
  }

  @Query({
    input: QueryCommandsByAgentInput,
    output: QueryCommandsByAgentOutput,
  })
  async queryCommandsByAgent(@Input() agentId: string) {
    const commands = await this.commandService.queryCommandsByAgent(agentId);
    return this.commandFormatter.toDtoList(commands);
  }

  @Mutation({
    input: MutationCreateCommandInput,
    output: MutationCreateCommandOutput,
  })
  async createCommand(@Input() data: CreateCommandInput) {
    const command = await this.commandService.createCommand(data);
    return this.commandFormatter.toDto(command);
  }

  @Mutation({
    input: MutationUpdateCommandInput,
    output: MutationUpdateCommandOutput,
  })
  async updateCommand(@Input() data: UpdateCommandInput) {
    const command = await this.commandService.updateCommand(data);
    return command ? this.commandFormatter.toDto(command) : null;
  }

  @Mutation({
    input: MutationDeleteCommandInput,
    output: MutationDeleteCommandOutput,
  })
  async deleteCommand(@Input() id: string) {
    await this.commandService.deleteCommand(id);
  }
}
