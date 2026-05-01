import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BUILTIN_COLOR_THEME_ID } from '@/server/shared/schemas/appearance-schemas';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class ResetThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearancePreferenceEntity> {
    this.logger.info('resetThemeUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = null;
    preferences.colorThemeId = BUILTIN_COLOR_THEME_ID;
    const result = await this.repository.savePreferences(preferences);
    this.logger.info('resetThemeUseCase completed');
    return result;
  }
}
