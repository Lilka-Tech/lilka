import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UserSettingsRepository } from '../repositories/user-settings.repository';
import type { RemoveModelPreferenceData } from '../types/remove-model-preference-data.type';

@Injectable()
export class RemoveModelPreferenceUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async execute(data: RemoveModelPreferenceData): Promise<boolean> {
    this.logger.info(`Removing model preference ${data.preferenceId}`);
    const result = await this.userSettingsRepository.deletePreference(data.preferenceId);
    this.logger.info(`Completed removing model preference ${data.preferenceId}`);
    return result;
  }
}
