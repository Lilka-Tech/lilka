import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsEntity } from '../entities/user-settings.entity';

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
  constructor(
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepository: Repository<UserSettingsEntity>,
    @InjectRepository(ModelPreferenceEntity)
    private readonly preferenceRepository: Repository<ModelPreferenceEntity>,
  ) {}

  async getOrCreateUserSettings(id?: string): Promise<UserSettingsEntity> {
    if (id) {
      return this.settingsRepository.findOneOrFail({
        where: { id },
        relations: ['modelPreferences', 'modelPreferences.model'],
      });
    }
    let settings = await this.settingsRepository.findOne({ where: {}, relations: ['modelPreferences'] });
    if (!settings) {
      settings = this.settingsRepository.create({
        toolExecutionMode: 'auto',
        enableStreaming: true,
      });
      settings = await this.settingsRepository.save(settings);
    }
    return settings;
  }

  async updateUserSettings(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    await this.settingsRepository.update(data.id, data);
    return this.getOrCreateUserSettings(data.id);
  }

  async addModelPreference(data: AddModelPreferenceData): Promise<ModelPreferenceEntity> {
    const preference = this.preferenceRepository.create({
      purpose: data.purpose,
      model: { id: data.modelId } as unknown as ModelPreferenceEntity['model'],
      userSettings: { id: data.settingsId } as unknown as ModelPreferenceEntity['userSettings'],
    });
    return this.preferenceRepository.save(preference);
  }

  async removeModelPreference(data: RemoveModelPreferenceData): Promise<boolean> {
    const result = await this.preferenceRepository.delete(data.preferenceId);
    return Boolean(result.affected);
  }

  async queryModelPreferences(settingsId: string): Promise<ModelPreferenceEntity[]> {
    return this.preferenceRepository.find({
      where: { userSettings: { id: settingsId } },
      relations: ['model'],
    });
  }
}
