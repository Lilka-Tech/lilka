import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { type AppearanceSettings, BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class ResetAppearanceSettingsUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceSettings> {
    this.logger.info('resetAppearanceSettingsUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = null;
    preferences.activeIconThemeId = null;
    preferences.colorThemeId = BUILTIN_COLOR_THEME_ID;
    preferences.defaultIconThemeId = BUILTIN_ICON_THEME_ID;
    preferences.codeIconThemeId = null;
    preferences.coworkIconThemeId = null;
    preferences.productIconThemeId = null;
    const saved = await this.repository.savePreferences(preferences);
    this.logger.info('resetAppearanceSettingsUseCase completed');
    return AppearanceManifestService.preferencesToSettings(saved);
  }
}
