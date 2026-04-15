import { Inject, Injectable } from '@nestjs/common';
import { CommandServiceContract } from '@/server/lilka/commands/domain/contracts/command-service.contract';
import { Result } from '@/server/shared/helpers/result.helper';
import { CommandContract } from '../../domain/contracts/command.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class CommandAdapter extends CommandContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(CommandServiceContract) private readonly commandService: CommandServiceContract,
  ) {
    super();
    this.logger.setContext(CommandAdapter.name);
  }

  async queryCommandById(id: string): Promise<Result<any>> {
    this.logger.info(`Querying command ${id} via adapter`);
    return this.commandService.findById(id);
  }
}
