import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

type UserSettingsWithPreferences = UserSettingsEntity & {
  modelPreferences: ModelPreferenceEntity[];
};

@Injectable()
export class GetOrCreateDefaultUserSettingsUseCase {
  private firstCreation?: Promise<UserSettingsWithPreferences>;
  constructor(
    @InjectPinoLogger(GetOrCreateDefaultUserSettingsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async execute(): Promise<UserSettingsWithPreferences> {
    this.logger.info('Fetching or creating default user settings');
    const existing = await this.userSettingsRepository.findFirstWithPreferences();
    if (existing) {
      let needsSave = false;
      if (existing.defaultTimeout == null) {
        existing.defaultTimeout = 300000;
        needsSave = true;
      }
      // Backfill title generation defaults for rows created before the feature was added
      if (existing.chatTitleEnabled == null) {
        existing.chatTitleEnabled = true;
        existing.chatTitleTriggerMessage = 1;
        existing.taskTitleEnabled = true;
        existing.taskTitleTriggerMessage = 1;
        needsSave = true;
      }
      if (existing.resumeInterruptedTasks == null) {
        existing.resumeInterruptedTasks = true;
        needsSave = true;
      }
      if (existing.contextWindowCapTokens === undefined) {
        existing.contextWindowCapTokens = null;
        needsSave = true;
      }
      if (existing.transcriptionModelId === undefined) {
        existing.transcriptionModelId = null;
        needsSave = true;
      }
      if (existing.transcriptionLanguage === undefined) {
        existing.transcriptionLanguage = null;
        needsSave = true;
      }
      if (existing.embeddingModelId === undefined) {
        existing.embeddingModelId = null;
        needsSave = true;
      }
      if (existing.localDisplayName === undefined) {
        existing.localDisplayName = null;
        needsSave = true;
      }
      if (existing.activeAccountName === undefined) {
        existing.activeAccountName = null;
        needsSave = true;
      }
      if (!existing.interfaceLanguage) {
        existing.interfaceLanguage = 'en';
        needsSave = true;
      }
      if (needsSave) {
        await this.userSettingsRepository.saveSettings(existing);
      }
      this.logger.info('Completed fetching or creating default user settings');
      return existing;
    }
    this.logger.info('Default settings not found, creating new draft');
    if (!this.firstCreation) {
      const pending = (async () => {
        // Concurrent first-use RPCs share one installation identity. Recheck after
        // the first lookup in case another bootstrap path already created it.
        const current = await this.userSettingsRepository.findFirstWithPreferences();
        if (current) return current;
        const draft = this.userSettingsRepository.createSettingsDraft({ defaultTimeout: 300000 });
        const saved = await this.userSettingsRepository.saveSettings(draft);
        this.logger.info('Completed fetching or creating default user settings');
        return Object.assign(saved, {
          modelPreferences: [] as ModelPreferenceEntity[],
        });
      })();
      this.firstCreation = pending;
      void pending
        .finally(() => {
          if (this.firstCreation === pending) this.firstCreation = undefined;
        })
        .catch(() => undefined);
    }
    return this.firstCreation;
  }
}
