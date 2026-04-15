import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsEntity } from '../entities/user-settings.entity';
import { PinoLogger } from 'nestjs-pino';

export interface UserSettingsUpdatePayload {
  toolExecutionMode?: 'auto' | 'manual';
  enableStreaming?: boolean;
  defaultTemperature?: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout?: number;
}

export interface ModelPreferenceCreatePayload {
  settingsId: string;
  purpose: string;
  modelId: string;
}

@Injectable()
export class UserSettingsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepo: Repository<UserSettingsEntity>,
    @InjectRepository(ModelPreferenceEntity)
    private readonly preferenceRepo: Repository<ModelPreferenceEntity>,
  ) {
    this.logger.setContext(UserSettingsRepository.name);}

  // ----- Settings -----

  async findFirstWithPreferences(): Promise<UserSettingsEntity | null> {
    this.logger.info('Fetching first user settings with preferences');
    return this.settingsRepo.findOne({
      where: {},
      relations: ['modelPreferences'],
    });
  }

  async findByIdWithPreferencesOrFail(id: string): Promise<UserSettingsEntity> {
    return this.settingsRepo.findOneOrFail({
      where: { id },
      relations: ['modelPreferences', 'modelPreferences.model'],
    });
  }

  createSettingsDraft(data: Partial<UserSettingsEntity>): UserSettingsEntity {
    return this.settingsRepo.create(data);
  }

  async saveSettings(entity: UserSettingsEntity): Promise<UserSettingsEntity> {
    return this.settingsRepo.save(entity);
  }

  async updateSettings(id: string, data: UserSettingsUpdatePayload): Promise<void> {
    await this.settingsRepo.update(id, data);
  }

  // ----- Model Preferences -----

  async findPreferencesBySettingsId(settingsId: string): Promise<ModelPreferenceEntity[]> {
    return this.preferenceRepo.find({
      where: { userSettings: { id: settingsId } },
      relations: ['model'],
    });
  }

  async createPreference(data: ModelPreferenceCreatePayload): Promise<ModelPreferenceEntity> {
    const preference = this.preferenceRepo.create({
      purpose: data.purpose,
      model: { id: data.modelId } as ModelPreferenceEntity['model'],
      userSettings: { id: data.settingsId } as ModelPreferenceEntity['userSettings'],
    });
    return this.preferenceRepo.save(preference);
  }

  async deletePreference(preferenceId: string): Promise<boolean> {
    const result = await this.preferenceRepo.delete(preferenceId);
    return Boolean(result.affected);
  }
}
