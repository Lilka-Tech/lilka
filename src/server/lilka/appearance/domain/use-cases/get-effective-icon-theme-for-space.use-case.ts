import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceSpace, IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceBuiltInRegistryService } from '../services/appearance-built-in-registry.service';
import { GetAppearanceSettingsUseCase } from './get-appearance-settings.use-case';
import { ListAvailableIconThemesUseCase } from './list-available-icon-themes.use-case';

@Injectable()
export class GetEffectiveIconThemeForSpaceUseCase {
  constructor(
    private readonly getAppearanceSettingsUseCase: GetAppearanceSettingsUseCase,
    private readonly listAvailableIconThemesUseCase: ListAvailableIconThemesUseCase,
    private readonly builtInRegistry: AppearanceBuiltInRegistryService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(space: AppearanceSpace): Promise<IconThemeManifest> {
    this.logger.info(`getEffectiveIconThemeForSpaceUseCase input=${space}`);
    const settings = await this.getAppearanceSettingsUseCase.execute();
    const selectedThemeId = space === 'default' ? settings.iconThemeBySpace.default : (settings.iconThemeBySpace[space] ?? settings.iconThemeBySpace.default);
    const result = (await this.findIconThemeManifest(selectedThemeId)) ?? this.builtInRegistry.listIconThemes()[0];
    this.logger.info(`getEffectiveIconThemeForSpaceUseCase completed id=${result.id}`);
    return result;
  }

  private async findIconThemeManifest(id: string): Promise<IconThemeManifest | null> {
    const themes = await this.listAvailableIconThemesUseCase.execute();
    return themes.find((theme) => theme.id === id) ?? null;
  }
}
