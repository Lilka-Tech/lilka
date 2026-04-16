import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CommandServiceContract } from '../../domain/contracts/command-service.contract';
import { CommandEntity } from '../../domain/entities/command.entity';
import { QueryCommandsByAgentUseCase } from '../../domain/use-cases/query-commands-by-agent.use-case';

@Injectable()
export class CommandAdapter extends CommandServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryCommandsByAgentUseCase: QueryCommandsByAgentUseCase,
  ) {
    super();
  }

  async findByAgentId(agentId: string): Promise<CommandEntity[]> {
    this.logger.info(`agentId=${agentId}`);
    const result = await this.queryCommandsByAgentUseCase.execute(agentId);
    this.logger.info(`completed`);
    return result;
  }
}
