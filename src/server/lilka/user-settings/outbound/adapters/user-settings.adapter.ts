import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { UserSettingsServiceContract } from '../../domain/contracts/user-settings-service.contract';
import type { UserSettingsEntity } from '../../domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';

@Injectable()
export class UserSettingsAdapter implements UserSettingsServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async getOrCreateDefault(): Promise<Result<UserSettingsEntity>> {
    return ResultHelper.executeWithLogs(this.logger, 'Getting default user settings', async () => {
      return this.getOrCreateDefaultUserSettingsUseCase.execute();
    });
  }
}
