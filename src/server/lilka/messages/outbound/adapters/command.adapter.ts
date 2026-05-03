import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { CommandContract } from '../../domain/contracts/command.contract';
import type { CommandSnapshot } from '../../domain/dtos/messages.dto';
import { CommandSnapshotMapper } from '../mappers/command-snapshot.mapper';

@Injectable()
export class CommandAdapter implements CommandContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
    private readonly queryCommandsUseCase: QueryCommandsUseCase,
    private readonly commandSnapshotMapper: CommandSnapshotMapper,
  ) {}

  async queryCommandById(id: string): Promise<Result<CommandSnapshot>> {
    this.logger.info(`id=${id}`);
    try {
      const result = await this.queryCommandByIdUseCase.execute(id);
      if (!result) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Command ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(this.commandSnapshotMapper.toSnapshot(result));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async queryCommands(): Promise<Result<CommandSnapshot[]>> {
    this.logger.info('input={}');
    try {
      const result = await this.queryCommandsUseCase.execute();
      this.logger.info(`completed`);
      return ResultHelper.ok(result.map((command) => this.commandSnapshotMapper.toSnapshot(command)));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
