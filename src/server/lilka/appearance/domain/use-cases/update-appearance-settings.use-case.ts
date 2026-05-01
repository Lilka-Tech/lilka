import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceSettings } from '@/server/shared/schemas/appearance-schemas';
import type { UpdateAppearanceSettingsInputType } from '../dtos/appearance.dto';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class UpdateAppearanceSettingsUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(settings: UpdateAppearanceSettingsInputType): Promise<AppearanceSettings> {
    this.logger.info('updateAppearanceSettingsUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    if (settings.colorThemeId !== undefined) {
      preferences.colorThemeId = settings.colorThemeId;
      preferences.activeThemeId = (await this.repository.findThemeById(settings.colorThemeId)) ? settings.colorThemeId : null;
    }
    if (settings.iconThemeBySpace !== undefined) {
      const iconThemeBySpace = settings.iconThemeBySpace;
      if (iconThemeBySpace.default !== undefined) {
        preferences.defaultIconThemeId = iconThemeBySpace.default;
        preferences.activeIconThemeId = (await this.repository.findIconThemeById(iconThemeBySpace.default)) ? iconThemeBySpace.default : null;
      }
      if ('code' in iconThemeBySpace) preferences.codeIconThemeId = iconThemeBySpace.code ?? null;
      if ('cowork' in iconThemeBySpace) preferences.coworkIconThemeId = iconThemeBySpace.cowork ?? null;
    }
    if ('productIconThemeId' in settings) preferences.productIconThemeId = settings.productIconThemeId ?? null;
    const saved = await this.repository.savePreferences(preferences);
    this.logger.info('updateAppearanceSettingsUseCase completed');
    return AppearanceManifestService.preferencesToSettings(saved);
  }
}
