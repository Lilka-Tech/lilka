import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';
import type { AddModelPreferenceData } from '../types/add-model-preference-data.type';
import type { RemoveModelPreferenceData } from '../types/remove-model-preference-data.type';
import type { UserSettingsUpdateData } from '../types/user-settings-update-data.type';

@Injectable()
export class UserSettingsService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {
    this.logger.setContext(UserSettingsService.name);
  }

  async getOrCreateDefault(): Promise<UserSettingsEntity> {
    this.logger.info('Fetching or creating default user settings');
    let settings = await this.userSettingsRepository.findFirstWithPreferences();
    if (!settings) {
      this.logger.info('Default settings not found, creating new draft');
      settings = this.userSettingsRepository.createSettingsDraft({
        toolExecutionMode: 'auto',
        enableStreaming: true,
      });
      settings = await this.userSettingsRepository.saveSettings(settings);
    }
    return settings;
  }

  async getById(id: string): Promise<UserSettingsEntity> {
    this.logger.info(`Fetching user settings by id: ${id}`);
    return this.userSettingsRepository.findByIdWithPreferencesOrFail(id);
  }

  async updateUserSettings(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    const { id, ...payload } = data;
    await this.userSettingsRepository.updateSettings(id, payload);
    return this.getById(id);
  }

  async addModelPreference(data: AddModelPreferenceData): Promise<ModelPreferenceEntity> {
    return this.userSettingsRepository.createPreference(data);
  }

  async removeModelPreference(data: RemoveModelPreferenceData): Promise<boolean> {
    return this.userSettingsRepository.deletePreference(data.preferenceId);
  }

  async queryModelPreferences(settingsId: string): Promise<ModelPreferenceEntity[]> {
    return this.userSettingsRepository.findPreferencesBySettingsId(settingsId);
  }
}
