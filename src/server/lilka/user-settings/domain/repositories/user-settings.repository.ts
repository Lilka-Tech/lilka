import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import type { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AmbientCaptureConfig } from '@/shared/models/ambient-capture.schema';
import type { DefaultCapabilityModelsMap } from '@/shared/models/capability-defaults.schema';
import { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsEntity } from '../entities/user-settings.entity';

export type AddModelPreferenceData = {
  settingsId: string;
  purpose: ModelPurpose;
  modelId: string;
};

export type RemoveModelPreferenceData = {
  preferenceId: string;
  settingsId: string;
};

export type UserSettingsUpdatePayload = {
  activeAccountId?: string | null;
  activeAccountName?: string | null;
  localDisplayName?: string | null;
  interfaceLanguage?: string;
  defaultTemperature?: number | null;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout?: number;
  lastModelsSyncAt?: Date | null;
  lastModelsSyncedCount?: number | null;
  lastModelsSyncFailedCount?: number | null;
  chatTitleEnabled?: boolean;
  chatTitleTriggerMessage?: number;
  chatTitleRegenerateEvery?: number | null;
  taskTitleEnabled?: boolean;
  taskTitleTriggerMessage?: number;
  taskTitleRegenerateEvery?: number | null;
  resumeInterruptedTasks?: boolean;
  contextWindowCapTokens?: number | null;
  transcriptionModelId?: string | null;
  transcriptionCredentialId?: string | null;
  transcriptionLanguage?: string | null;
  embeddingModelId?: string | null;
  embeddingCredentialId?: string | null;
  defaultCapabilityModels?: DefaultCapabilityModelsMap | null;
  ambientCaptureConfig?: AmbientCaptureConfig | null;
};

export type UserSettingsUpdateData = UserSettingsUpdatePayload & { id: string };

@Injectable()
export class UserSettingsRepository {
  constructor(
    @InjectPinoLogger(UserSettingsRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepo: Repository<UserSettingsEntity>,
    @InjectRepository(ModelPreferenceEntity)
    private readonly preferenceRepo: Repository<ModelPreferenceEntity>,
  ) {}

  // ----- Settings -----

  async findFirstIdentity(): Promise<Pick<UserSettingsEntity, 'id' | 'activeAccountId'> | null> {
    return this.settingsRepo.findOne({
      where: {},
      select: { id: true, activeAccountId: true },
    });
  }

  async findFirstWithPreferences(): Promise<(UserSettingsEntity & { modelPreferences: ModelPreferenceEntity[] }) | null> {
    this.logger.info('input={}');
    const settings = await this.settingsRepo.findOne({ where: {} });
    if (!settings) {
      this.logger.debug('completed');
      return null;
    }
    const modelPreferences = await this.preferenceRepo.find({
      where: { userSettings: { id: settings.id } },
    });
    this.logger.debug('completed');
    return Object.assign(settings, { modelPreferences });
  }

  async findAllWithPreferences(): Promise<Array<UserSettingsEntity & { modelPreferences: ModelPreferenceEntity[] }>> {
    this.logger.info('input={}');
    const list = await this.settingsRepo.find();
    const hydrated = await Promise.all(
      list.map(async (settings) => {
        const modelPreferences = await this.preferenceRepo.find({
          where: { userSettings: { id: settings.id } },
        });
        return Object.assign(settings, { modelPreferences });
      }),
    );
    this.logger.debug('completed');
    return hydrated;
  }

  async findByIdWithPreferencesOrFail(id: string): Promise<UserSettingsEntity & { modelPreferences: ModelPreferenceEntity[] }> {
    this.logger.debug(`input=${id}`);
    const settings = await this.settingsRepo.findOneOrFail({
      where: { id: id as string },
    });
    const modelPreferences = await this.preferenceRepo.find({
      where: { userSettings: { id: settings.id } },
      relations: ['model'],
    });
    this.logger.debug('completed');
    return Object.assign(settings, { modelPreferences });
  }

  createSettingsDraft(data: Partial<UserSettingsEntity>): UserSettingsEntity {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const result = this.settingsRepo.create(data);
    this.logger.debug('completed');
    return result;
  }

  async saveSettings(entity: UserSettingsEntity): Promise<UserSettingsEntity> {
    this.logger.debug(`input=${entity.id}`);
    const result = runSerializedManagerTransaction(this.settingsRepo.manager, (manager) => manager.getRepository(UserSettingsEntity).save(entity));
    this.logger.debug('completed');
    return result;
  }

  async updateSettings(id: string, data: UserSettingsUpdatePayload): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id, data })}`);
    await this.settingsRepo.update(id as string, data);
    this.logger.debug('completed');
  }

  // ----- Model Preferences -----

  async findPreferencesBySettingsId(settingsId: string): Promise<ModelPreferenceEntity[]> {
    this.logger.debug(`input=${settingsId}`);
    const result = this.preferenceRepo.find({
      where: { userSettings: { id: settingsId } },
      relations: ['model'],
    });
    this.logger.debug('completed');
    return result;
  }

  async createPreference(data: AddModelPreferenceData): Promise<ModelPreferenceEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const preference = this.preferenceRepo.create({
      purpose: data.purpose,
      model: { id: data.modelId } as ModelPreferenceEntity['model'],
      userSettings: {
        id: data.settingsId,
      } as ModelPreferenceEntity['userSettings'],
    });
    const result = runSerializedManagerTransaction(this.preferenceRepo.manager, (manager) => manager.getRepository(ModelPreferenceEntity).save(preference));
    this.logger.debug('completed');
    return result;
  }

  createPreferenceDraft(data: { purpose: ModelPreferenceEntity['purpose']; settingsId: string }): ModelPreferenceEntity {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const result = this.preferenceRepo.create({
      purpose: data.purpose,
      userSettings: {
        id: data.settingsId,
      } as ModelPreferenceEntity['userSettings'],
      model: null,
    });
    this.logger.debug('completed');
    return result;
  }

  async savePreferences(entities: ModelPreferenceEntity[]): Promise<ModelPreferenceEntity[]> {
    this.logger.debug(`input=count=${entities.length}`);
    const result = runSerializedManagerTransaction(this.preferenceRepo.manager, (manager) => manager.getRepository(ModelPreferenceEntity).save(entities));
    this.logger.debug('completed');
    return result;
  }

  async deletePreference(preferenceId: string): Promise<boolean> {
    this.logger.debug(`input=${preferenceId}`);
    const result = await this.preferenceRepo.delete(preferenceId);
    this.logger.debug('completed');
    return Boolean(result.affected);
  }
}
