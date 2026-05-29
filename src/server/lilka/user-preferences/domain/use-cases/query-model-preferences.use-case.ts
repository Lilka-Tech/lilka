import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class QueryModelPreferencesUseCase {
  constructor(
    @InjectPinoLogger(QueryModelPreferencesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async execute(settingsId: string): Promise<ModelPreferenceEntity[]> {
    this.logger.info(`Querying model preferences for settings ${settingsId}`);
    return this.userSettingsRepository.findPreferencesBySettingsId(settingsId);
  }
}
