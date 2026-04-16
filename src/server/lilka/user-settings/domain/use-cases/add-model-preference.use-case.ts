import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';
import type { AddModelPreferenceData } from '../types/add-model-preference-data.type';

@Injectable()
export class AddModelPreferenceUseCase {
  constructor(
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
