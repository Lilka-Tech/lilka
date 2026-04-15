import { Inject, Injectable } from '@nestjs/common';
import { UserSettingsServiceContract } from '@/server/lilka/user-settings/domain/contracts/user-settings-service.contract';
import { Result } from '@/server/shared/helpers/result.helper';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class UserSettingsAdapter extends UserSettingsContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(UserSettingsServiceContract)
    private readonly userSettingsService: UserSettingsServiceContract,
  ) {
    super();
    this.logger.setContext(UserSettingsAdapter.name);
  }

  async getOrCreateDefault(): Promise<Result<any>> {
    this.logger.info('Getting default user settings via adapter');
    return this.userSettingsService.getOrCreateDefault();
  }
}
