import type { TextStreamPart, ToolSet } from 'ai';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateCommandInput,
  type ExecuteCommandInput,
  MutationCreateCommand,
  MutationDeleteCommand,
  MutationExecuteCommand,
  MutationUpdateCommand,
  QueryCommandById,
  QueryCommands,
  QueryCommandsByAgent,
  type UpdateCommandInput,
} from '@/server/modules/commands/inbound/dtos/command.dtos';
import { CommandService } from '../../domain/services/command.service';

@Router()
export class CommandRouter {
  constructor(private readonly commandService: CommandService) {}

  @Query({
    output: QueryCommands.output,
  })
  queryCommands() {
    return this.commandService.queryCommands();
  }

  @Query({
    input: QueryCommandById.input,
    output: QueryCommandById.output,
  })
  queryCommandById(@Input() id: string) {
    return this.commandService.queryCommandById(id);
  }

  @Query({
    input: QueryCommandsByAgent.input,
    output: QueryCommandsByAgent.output,
  })
  queryCommandsByAgent(@Input() agentId: string) {
    return this.commandService.queryCommandsByAgent(agentId);
  }

  @Mutation({
    input: MutationCreateCommand.input,
    output: MutationCreateCommand.output,
  })
  createCommand(@Input() data: CreateCommandInput) {
    return this.commandService.createCommand(data);
  }

  @Mutation({
    input: MutationUpdateCommand.input,
    output: MutationUpdateCommand.output,
  })
  updateCommand(@Input() data: UpdateCommandInput) {
    return this.commandService.updateCommand(data);
  }

  @Mutation({
    input: MutationDeleteCommand.input,
    output: MutationDeleteCommand.output,
  })
  deleteCommand(@Input() id: string) {
    return this.commandService.deleteCommand(id);
  }

  @Subscription({
    input: MutationExecuteCommand.input,
    output: MutationExecuteCommand.output,
  })
  executeCommand(@Input() data: ExecuteCommandInput): AsyncGenerator<TextStreamPart<ToolSet>> {
    return this.commandService.executeCommand(data);
  }
}
