import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

export interface RemoveModelPreferenceData {
  preferenceId: string;
  settingsId: string;
}

@Injectable()
export class RemoveModelPreferenceUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {
    this.logger.setContext(RemoveModelPreferenceUseCase.name);
  }

  async execute(data: RemoveModelPreferenceData): Promise<boolean> {
    this.logger.info(`Removing model preference ${data.preferenceId}`);
    return this.userSettingsRepository.deletePreference(data.preferenceId);
  }
}
