import type { TextStreamPart, ToolSet } from 'ai';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateCommandInput,
  type ExecuteCommandInput,
  MutationCreateCommandInput,
  MutationCreateCommandOutput,
  MutationDeleteCommandInput,
  MutationDeleteCommandOutput,
  MutationExecuteCommandInput,
  MutationExecuteCommandOutput,
  MutationUpdateCommandInput,
  MutationUpdateCommandOutput,
  QueryCommandByIdInput,
  QueryCommandByIdOutput,
  QueryCommandsByAgentInput,
  QueryCommandsByAgentOutput,
  QueryCommandsOutput,
  type UpdateCommandInput,
} from '@/server/modules/commands/inbound/dtos/command.dtos';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import { CommandService } from '../../domain/services/command.service';

@Router()
export class CommandRouter {
  constructor(private readonly commandService: CommandService) {}

  @Query({
    output: QueryCommandsOutput,
  })
  queryCommands() {
    return this.commandService.queryCommands();
  }

  @Query({
    input: QueryCommandByIdInput,
    output: QueryCommandByIdOutput,
  })
  queryCommandById(@Input() id: string) {
    return this.commandService.queryCommandById(id);
  }

  @Query({
    input: QueryCommandsByAgentInput,
    output: QueryCommandsByAgentOutput,
  })
  queryCommandsByAgent(@Input() agentId: string) {
    return this.commandService.queryCommandsByAgent(agentId);
  }

  @Mutation({
    input: MutationCreateCommandInput,
    output: MutationCreateCommandOutput,
  })
  createCommand(@Input() data: CreateCommandInput) {
    return this.commandService.createCommand(data);
  }

  @Mutation({
    input: MutationUpdateCommandInput,
    output: MutationUpdateCommandOutput,
  })
  updateCommand(@Input() data: UpdateCommandInput) {
    return this.commandService.updateCommand(data);
  }

  @Mutation({
    input: MutationDeleteCommandInput,
    output: MutationDeleteCommandOutput,
  })
  deleteCommand(@Input() id: string) {
    return this.commandService.deleteCommand(id);
  }

  @Subscription({
    input: MutationExecuteCommandInput,
    output: MutationExecuteCommandOutput,
  })
  executeCommand(
    @Input() data: ExecuteCommandInput,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    return this.commandService.executeCommand(data);
  }
}
