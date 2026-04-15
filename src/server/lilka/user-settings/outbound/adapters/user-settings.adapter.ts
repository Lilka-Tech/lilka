import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { UserSettingsServiceContract } from '../../domain/contracts/user-settings-service.contract';
import type { ModelPreferenceEntity } from '../../domain/entities/model-preference.entity';
import type { UserSettingsEntity } from '../../domain/entities/user-settings.entity';
import { AddModelPreferenceUseCase } from '../../domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from '../../domain/use-cases/get-user-settings-by-id.use-case';
import { RemoveModelPreferenceUseCase } from '../../domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from '../../domain/use-cases/update-user-settings.use-case';

@Injectable()
export class UserSettingsAdapter extends UserSettingsServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
    private readonly updateUserSettingsUseCase: UpdateUserSettingsUseCase,
    private readonly addModelPreferenceUseCase: AddModelPreferenceUseCase,
    private readonly removeModelPreferenceUseCase: RemoveModelPreferenceUseCase,
  ) {
    super();
    this.logger.setContext(UserSettingsAdapter.name);
  }

  async getOrCreateDefault(): Promise<Result<UserSettingsEntity>> {
    this.logger.info('Getting default user settings via adapter');
    return ResultHelper.wrap(this.getOrCreateDefaultUserSettingsUseCase.execute());
  }

  async findById(id: string): Promise<Result<UserSettingsEntity>> {
    this.logger.info(`Finding user settings ${id} via adapter`);
    return ResultHelper.wrap(this.getUserSettingsByIdUseCase.execute(id));
  }

  async update(id: string, data: Partial<UserSettingsEntity>): Promise<Result<UserSettingsEntity>> {
    this.logger.info(`Updating user settings ${id} via adapter`);
    return ResultHelper.wrap(this.updateUserSettingsUseCase.execute({ id, ...data }));
  }

  async addPreference(data: any): Promise<Result<ModelPreferenceEntity>> {
    this.logger.info('Adding model preference via adapter');
    return ResultHelper.wrap(this.addModelPreferenceUseCase.execute(data));
  }

  async removePreference(id: string): Promise<Result<boolean>> {
    this.logger.info(`Removing model preference ${id} via adapter`);
    return ResultHelper.wrap(
      this.removeModelPreferenceUseCase.execute({ preferenceId: id, settingsId: '' }),
    );
  }
}
