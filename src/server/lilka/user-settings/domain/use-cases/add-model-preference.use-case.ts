import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { type AddModelPreferenceData, UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class AddModelPreferenceUseCase {
  constructor(
    @InjectPinoLogger(AddModelPreferenceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async execute(data: AddModelPreferenceData): Promise<ModelPreferenceEntity> {
    this.logger.info(`Adding model preference for settings ${data.settingsId}, purpose ${data.purpose}`);
    const preference = await this.userSettingsRepository.createPreference(data);
    this.logger.info(`Completed adding model preference for settings ${data.settingsId}`);
    return preference;
  }
}
