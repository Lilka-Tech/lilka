import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class QueryModelPreferencesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {
    this.logger.setContext(QueryModelPreferencesUseCase.name);
  }

  async execute(settingsId: string): Promise<ModelPreferenceEntity[]> {
    this.logger.info(`Querying model preferences for settings ${settingsId}`);
    return this.userSettingsRepository.findPreferencesBySettingsId(settingsId);
  }
}
