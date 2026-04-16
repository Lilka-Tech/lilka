import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class GetOrCreateDefaultUserSettingsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async execute(): Promise<UserSettingsEntity> {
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
    this.logger.info('Completed fetching or creating default user settings');
    return settings;
  }
}
