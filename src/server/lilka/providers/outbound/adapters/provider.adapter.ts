import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ProviderServiceContract } from '../../domain/contracts/provider-service.contract';
import { SyncAllModelsUseCase } from '../../domain/use-cases/sync-all-models.use-case';

@Injectable()
export class ProviderAdapter implements ProviderServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
  ) {}

  async syncAllModels(): Promise<Result<{ synced: number; failed: Array<{ provider: string; error: string }> }>> {
    this.logger.info(`input=`);
    try {
      const result = await this.syncAllModelsUseCase.execute();
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
