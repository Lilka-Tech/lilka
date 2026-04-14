import { Inject, Injectable, Logger } from '@nestjs/common';
import { UserSettingsServiceContract } from '@/server/lilka/user-settings/domain/contracts/user-settings-service.contract';
import { Result } from '@/server/shared/common/result.helper';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';

@Injectable()
export class UserSettingsAdapter extends UserSettingsContract {
  private readonly logger = new Logger(UserSettingsAdapter.name);

  constructor(
    @Inject(UserSettingsServiceContract)
    private readonly userSettingsService: UserSettingsServiceContract,
  ) {
    super();
  }

  async getOrCreateDefault(): Promise<Result<any>> {
    this.logger.log('Getting default user settings via adapter');
    return this.userSettingsService.getOrCreateDefault();
  }
}
