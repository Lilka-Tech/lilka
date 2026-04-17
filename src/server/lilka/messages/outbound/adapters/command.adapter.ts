import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { CommandContract } from '../../domain/contracts/command.contract';

@Injectable()
export class CommandAdapter extends CommandContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(QueryCommandByIdUseCase) private readonly queryCommandByIdUseCase: QueryCommandByIdUseCase,
  ) {
    super();
  }

  async queryCommandById(id: string): Promise<Result<CommandEntity>> {
    this.logger.info(`id=${id}`);
    try {
      const result = await this.queryCommandByIdUseCase.execute(id);
      if (!result) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Command ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
