import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsEntity } from '../entities/user-settings.entity';
import type { ModelPreferenceCreatePayload } from '../types/model-preference-create-payload.type';
import type { UserSettingsUpdatePayload } from '../types/user-settings-update-payload.type';

@Injectable()
export class UserSettingsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepo: Repository<UserSettingsEntity>,
    @InjectRepository(ModelPreferenceEntity)
    private readonly preferenceRepo: Repository<ModelPreferenceEntity>,
  ) {}

  // ----- Settings -----

  async findFirstWithPreferences(): Promise<UserSettingsEntity | null> {
    this.logger.info('input={}');
    const result = this.settingsRepo.findOne({
      where: {},
      relations: ['modelPreferences'],
    });
    this.logger.info('completed');
    return result;
  }

  async findAllWithPreferences(): Promise<UserSettingsEntity[]> {
    this.logger.info('input={}');
    const result = this.settingsRepo.find({
      relations: ['modelPreferences'],
    });
    this.logger.info('completed');
    return result;
  }

  async findByIdWithPreferencesOrFail(id: string): Promise<UserSettingsEntity> {
    this.logger.info(`input=${id}`);
    const result = this.settingsRepo.findOneOrFail({
      where: { id: id as string },
      relations: ['modelPreferences', 'modelPreferences.model'],
    });
    this.logger.info('completed');
    return result;
  }

  createSettingsDraft(data: Partial<UserSettingsEntity>): UserSettingsEntity {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.settingsRepo.create(data);
    this.logger.info('completed');
    return result;
  }

  async saveSettings(entity: UserSettingsEntity): Promise<UserSettingsEntity> {
    this.logger.info(`input=${entity.id}`);
    const result = this.settingsRepo.save(entity);
    this.logger.info('completed');
    return result;
  }

  async updateSettings(id: string, data: UserSettingsUpdatePayload): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    await this.settingsRepo.update(id as string, data);
    this.logger.info('completed');
  }

  // ----- Model Preferences -----

  async findPreferencesBySettingsId(settingsId: string): Promise<ModelPreferenceEntity[]> {
    this.logger.info(`input=${settingsId}`);
    const result = this.preferenceRepo.find({
      where: { userSettings: { id: settingsId } },
      relations: ['model'],
    });
    this.logger.info('completed');
    return result;
  }

  async createPreference(data: ModelPreferenceCreatePayload): Promise<ModelPreferenceEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const preference = this.preferenceRepo.create({
      purpose: data.purpose,
      model: { id: data.modelId } as ModelPreferenceEntity['model'],
      userSettings: { id: data.settingsId } as ModelPreferenceEntity['userSettings'],
    });
    const result = this.preferenceRepo.save(preference);
    this.logger.info('completed');
    return result;
  }

  createPreferenceDraft(data: { purpose: ModelPreferenceEntity['purpose']; settingsId: string }): ModelPreferenceEntity {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.preferenceRepo.create({
      purpose: data.purpose,
      userSettings: { id: data.settingsId } as ModelPreferenceEntity['userSettings'],
      model: null,
    });
    this.logger.info('completed');
    return result;
  }

  async savePreferences(entities: ModelPreferenceEntity[]): Promise<ModelPreferenceEntity[]> {
    this.logger.info(`input=count=${entities.length}`);
    const result = this.preferenceRepo.save(entities);
    this.logger.info('completed');
    return result;
  }

  async deletePreference(preferenceId: string): Promise<boolean> {
    this.logger.info(`input=${preferenceId}`);
    const result = await this.preferenceRepo.delete(preferenceId);
    this.logger.info('completed');
    return Boolean(result.affected);
  }
}
