import { Injectable, Logger } from '@nestjs/common';
import { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

export interface UserSettingsUpdateData {
  id: string;
  toolExecutionMode?: 'auto' | 'manual';
  enableStreaming?: boolean;
  defaultTemperature?: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout?: number;
}

export interface AddModelPreferenceData {
  settingsId: string;
  purpose: string;
  modelId: string;
}

export interface RemoveModelPreferenceData {
  preferenceId: string;
  settingsId: string;
}

@Injectable()
export class UserSettingsService {
  private readonly logger = new Logger(UserSettingsService.name);

  constructor(private readonly userSettingsRepository: UserSettingsRepository) {}

  async getOrCreateDefault(): Promise<UserSettingsEntity> {
    this.logger.log('Fetching or creating default user settings');
    let settings = await this.userSettingsRepository.findFirstWithPreferences();
    if (!settings) {
      this.logger.log('Default settings not found, creating new draft');
      settings = this.userSettingsRepository.createSettingsDraft({
        toolExecutionMode: 'auto',
        enableStreaming: true,
      });
      settings = await this.userSettingsRepository.saveSettings(settings);
    }
    return settings;
  }

  async getById(id: string): Promise<UserSettingsEntity> {
    this.logger.log(`Fetching user settings by id: ${id}`);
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
