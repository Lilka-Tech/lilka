import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';
import type { UserSettingsUpdateData } from '../types/user-settings-update-data.type';
import { GetUserSettingsByIdUseCase } from './get-user-settings-by-id.use-case';

@Injectable()
export class UpdateUserSettingsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
  ) {
    this.logger.setContext(UpdateUserSettingsUseCase.name);
  }

  async execute(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    const { id, ...payload } = data;
    this.logger.info(`Updating user settings: ${id}`);
    await this.userSettingsRepository.updateSettings(id, payload);
    return this.getUserSettingsByIdUseCase.execute(id);
  }
}
