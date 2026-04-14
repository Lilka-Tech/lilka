import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandServiceContract } from '@/server/lilka/commands/domain/contracts/command-service.contract';
import { Result } from '@/server/shared/common/result.helper';
import { CommandContract } from '../../domain/contracts/command.contract';

@Injectable()
export class CommandAdapter extends CommandContract {
  private readonly logger = new Logger(CommandAdapter.name);

  constructor(
    @Inject(CommandServiceContract) private readonly commandService: CommandServiceContract,
  ) {
    super();
  }

  async queryCommandById(id: string): Promise<Result<any>> {
    this.logger.log(`Querying command ${id} via adapter`);
    return this.commandService.findById(id);
  }
}
