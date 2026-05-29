import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolExecutionMode } from '@/server/shared/enums/tools/tool-execution-mode.enum';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

type UserSettingsWithPreferences = UserSettingsEntity & { modelPreferences: ModelPreferenceEntity[] };

@Injectable()
export class GetOrCreateDefaultUserSettingsUseCase {
  constructor(
    @InjectPinoLogger(GetOrCreateDefaultUserSettingsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async execute(): Promise<UserSettingsWithPreferences> {
    this.logger.info('Fetching or creating default user settings');
    const existing = await this.userSettingsRepository.findFirstWithPreferences();
    if (existing) {
      if (existing.defaultTimeout === 600000) {
        existing.defaultTimeout = 120000;
        await this.userSettingsRepository.saveSettings(existing);
      }
      this.logger.info('Completed fetching or creating default user settings');
      return existing;
    }
    this.logger.info('Default settings not found, creating new draft');
    const draft = this.userSettingsRepository.createSettingsDraft({
      toolExecutionMode: ToolExecutionMode.AUTO,
      enableStreaming: true,
    });
    const saved = await this.userSettingsRepository.saveSettings(draft);
    this.logger.info('Completed fetching or creating default user settings');
    return Object.assign(saved, { modelPreferences: [] as ModelPreferenceEntity[] });
  }
}
