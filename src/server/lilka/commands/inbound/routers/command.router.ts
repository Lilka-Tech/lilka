import { PinoLogger } from 'nestjs-pino';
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
    private readonly logger: PinoLogger,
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
    this.logger.info(`input={}`);
    try {
      const commands = await this.queryCommandsUseCase.execute();
      const result = this.commandFormatter.toCommandListResponse(commands);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryCommandByIdInput,
    output: CommandResponseDto.QueryCommandByIdOutput,
  })
  async queryCommandById(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const command = await this.queryCommandByIdUseCase.execute(id);
      const result = command ? this.commandFormatter.toCommandResponse(command) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryCommandsByAgentInput,
    output: CommandResponseDto.QueryCommandsByAgentOutput,
  })
  async queryCommandsByAgent(@Input() agentId: string) {
    this.logger.info(`input=${JSON.stringify({ agentId })}`);
    try {
      const commands = await this.queryCommandsByAgentUseCase.execute(agentId);
      const result = this.commandFormatter.toCommandListResponse(commands);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateCommandInput,
    output: CommandResponseDto.MutationCreateCommandOutput,
  })
  async createCommand(@Input() data: CreateCommandInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const command = await this.createCommandUseCase.execute(data);
      const result = this.commandFormatter.toCommandResponse(command);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateCommandInput,
    output: CommandResponseDto.MutationUpdateCommandOutput,
  })
  async updateCommand(@Input() data: UpdateCommandInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const command = await this.updateCommandUseCase.execute(data);
      const result = command ? this.commandFormatter.toCommandResponse(command) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteCommandInput,
    output: CommandResponseDto.MutationDeleteCommandOutput,
  })
  async deleteCommand(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.deleteCommandUseCase.execute(id);
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
