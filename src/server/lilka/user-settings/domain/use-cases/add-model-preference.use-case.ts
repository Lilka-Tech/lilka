import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

export interface AddModelPreferenceData {
  settingsId: string;
  purpose: string;
  modelId: string;
}

@Injectable()
export class AddModelPreferenceUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {
    this.logger.setContext(AddModelPreferenceUseCase.name);
  }

  async execute(data: AddModelPreferenceData): Promise<ModelPreferenceEntity> {
    this.logger.info(
      `Adding model preference for settings ${data.settingsId}, purpose ${data.purpose}`,
    );
    return this.userSettingsRepository.createPreference(data);
  }
}
