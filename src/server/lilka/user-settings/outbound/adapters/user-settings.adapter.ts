import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { UserSettingsServiceContract } from '../../domain/contracts/user-settings-service.contract';
import type { UserSettingsEntity } from '../../domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';

@Injectable()
export class UserSettingsAdapter extends UserSettingsServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
  ) {
    super();
  }

  async getOrCreateDefault(): Promise<Result<UserSettingsEntity>> {
    this.logger.info('Getting default user settings');
    try {
      const result = await this.getOrCreateDefaultUserSettingsUseCase.execute();
      this.logger.info('completed');
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
