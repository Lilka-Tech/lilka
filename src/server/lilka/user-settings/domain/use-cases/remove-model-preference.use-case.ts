import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type RemoveModelPreferenceData, UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class RemoveModelPreferenceUseCase {
  constructor(
    @InjectPinoLogger(RemoveModelPreferenceUseCase.name)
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
