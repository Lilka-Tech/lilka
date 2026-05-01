import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BUILTIN_ICON_THEME_ID } from '@/server/shared/schemas/appearance-schemas';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class ResetIconThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearancePreferenceEntity> {
    this.logger.info('resetIconThemeUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeIconThemeId = null;
    preferences.defaultIconThemeId = BUILTIN_ICON_THEME_ID;
    preferences.codeIconThemeId = null;
    preferences.coworkIconThemeId = null;
    const result = await this.repository.savePreferences(preferences);
    this.logger.info('resetIconThemeUseCase completed');
    return result;
  }
}
