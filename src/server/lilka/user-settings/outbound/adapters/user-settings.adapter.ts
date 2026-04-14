import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { UserSettingsServiceContract } from '../../domain/contracts/user-settings-service.contract';
import type { ModelPreferenceEntity } from '../../domain/entities/model-preference.entity';
import type { UserSettingsEntity } from '../../domain/entities/user-settings.entity';
import { UserSettingsService } from '../../domain/services/user-settings.service';

@Injectable()
export class UserSettingsAdapter extends UserSettingsServiceContract {
  private readonly logger = new Logger(UserSettingsAdapter.name);

  constructor(private readonly userSettingsService: UserSettingsService) {
    super();
  }

  async getOrCreateDefault(): Promise<Result<UserSettingsEntity>> {
    this.logger.log('Getting default user settings via adapter');
    return ResultHelper.wrap(this.userSettingsService.getOrCreateDefault());
  }

  async findById(id: string): Promise<Result<UserSettingsEntity>> {
    this.logger.log(`Finding user settings ${id} via adapter`);
    return ResultHelper.wrap(this.userSettingsService.getById(id));
  }

  async update(id: string, data: Partial<UserSettingsEntity>): Promise<Result<UserSettingsEntity>> {
    this.logger.log(`Updating user settings ${id} via adapter`);
    return ResultHelper.wrap(this.userSettingsService.updateUserSettings({ id, ...data }));
  }

  async addPreference(data: any): Promise<Result<ModelPreferenceEntity>> {
    this.logger.log('Adding model preference via adapter');
    return ResultHelper.wrap(this.userSettingsService.addModelPreference(data));
  }

  async removePreference(id: string): Promise<Result<boolean>> {
    this.logger.log(`Removing model preference ${id} via adapter`);
    return ResultHelper.wrap(
      this.userSettingsService.removeModelPreference({ preferenceId: id, settingsId: '' }),
    );
  }
}
