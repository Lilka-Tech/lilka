import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { CommandServiceContract } from '../../domain/contracts/command-service.contract';
import type { CommandEntity } from '../../domain/entities/command.entity';
import { CreateCommandUseCase } from '../../domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '../../domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '../../domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '../../domain/use-cases/query-commands.use-case';
import { QueryCommandsByAgentUseCase } from '../../domain/use-cases/query-commands-by-agent.use-case';
import { UpdateCommandUseCase } from '../../domain/use-cases/update-command.use-case';

@Injectable()
export class CommandAdapter extends CommandServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryCommandsUseCase: QueryCommandsUseCase,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
    private readonly queryCommandsByAgentUseCase: QueryCommandsByAgentUseCase,
    private readonly createCommandUseCase: CreateCommandUseCase,
    private readonly updateCommandUseCase: UpdateCommandUseCase,
    private readonly deleteCommandUseCase: DeleteCommandUseCase,
  ) {
    super();
  }

  async findAll(): Promise<Result<CommandEntity[]>> {
    this.logger.info('Fetching all commands via adapter');
    return ResultHelper.wrap(this.queryCommandsUseCase.execute());
  }

  async findById(id: string): Promise<Result<CommandEntity>> {
    this.logger.info({ id }, 'Fetching command via adapter');
    const command = await this.queryCommandByIdUseCase.execute(id);
    if (!command) {
      return ResultHelper.fail(new Error(`Command ${id} not found`));
    }
    return ResultHelper.ok(command);
  }

  async findByAgentId(agentId: string): Promise<Result<CommandEntity[]>> {
    this.logger.info({ agentId }, 'Fetching commands for agent via adapter');
    return ResultHelper.wrap(this.queryCommandsByAgentUseCase.execute(agentId));
  }

  async create(data: Partial<CommandEntity>): Promise<Result<CommandEntity>> {
    this.logger.info('Creating command via adapter');
    return ResultHelper.wrap(this.createCommandUseCase.execute(data as any));
  }

  async update(id: string, data: Partial<CommandEntity>): Promise<Result<CommandEntity>> {
    this.logger.info({ id }, 'Updating command via adapter');
    const result = await this.updateCommandUseCase.execute({ id, ...data } as any);
    if (!result) {
      return ResultHelper.fail(new Error(`Command ${id} not found`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info({ id }, 'Deleting command via adapter');
    return ResultHelper.wrap(this.deleteCommandUseCase.execute(id));
  }
}
