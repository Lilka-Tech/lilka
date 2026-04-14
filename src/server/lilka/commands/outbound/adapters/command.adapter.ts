import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { CommandServiceContract } from '../../domain/contracts/command-service.contract';
import type { CommandEntity } from '../../domain/entities/command.entity';
import { CommandService } from '../../domain/services/command.service';

@Injectable()
export class CommandAdapter extends CommandServiceContract {
  private readonly logger = new Logger(CommandAdapter.name);

  constructor(private readonly commandService: CommandService) {
    super();
  }

  async findAll(): Promise<Result<CommandEntity[]>> {
    this.logger.log('Fetching all commands via adapter');
    return ResultHelper.wrap(this.commandService.queryCommands());
  }

  async findById(id: string): Promise<Result<CommandEntity>> {
    this.logger.log(`Fetching command ${id} via adapter`);
    const command = await this.commandService.queryCommandById(id);
    if (!command) {
      return ResultHelper.fail(new Error(`Command ${id} not found`));
    }
    return ResultHelper.ok(command);
  }

  async findByAgentId(agentId: string): Promise<Result<CommandEntity[]>> {
    this.logger.log(`Fetching commands for agent ${agentId} via adapter`);
    return ResultHelper.wrap(this.commandService.queryCommandsByAgent(agentId));
  }

  async create(data: Partial<CommandEntity>): Promise<Result<CommandEntity>> {
    this.logger.log('Creating command via adapter');
    return ResultHelper.wrap(this.commandService.createCommand(data as any));
  }

  async update(id: string, data: Partial<CommandEntity>): Promise<Result<CommandEntity>> {
    this.logger.log(`Updating command ${id} via adapter`);
    return ResultHelper.wrap(this.commandService.updateCommand({ id, ...data } as any));
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting command ${id} via adapter`);
    return ResultHelper.wrap(this.commandService.deleteCommand(id));
  }
}
