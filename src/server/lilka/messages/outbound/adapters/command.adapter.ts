import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands.use-case';
import { CommandContract } from '../../domain/contracts/command.contract';

@Injectable()
export class CommandAdapter implements CommandContract {
  constructor(
    @InjectPinoLogger(CommandAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
    private readonly queryCommandsUseCase: QueryCommandsUseCase,
  ) {}

  async queryCommandById(projectId: string, id: string): Promise<CommandEntity> {
    this.logger.info(`id=${id}`);
    try {
      const result = await this.queryCommandByIdUseCase.execute(projectId, id);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }

  async queryCommands(projectId: string): Promise<CommandEntity[]> {
    this.logger.info(`projectId=${projectId}`);
    try {
      const result = await this.queryCommandsUseCase.execute(projectId);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
