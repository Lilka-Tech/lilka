import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ColorThemeManifest, ResolvedColorTheme } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceBuiltInRegistryService } from '../services/appearance-built-in-registry.service';
import { AppearanceColorThemeResolverService } from '../services/appearance-color-theme-resolver.service';
import { GetAppearanceSettingsUseCase } from './get-appearance-settings.use-case';
import { ListAvailableColorThemesUseCase } from './list-available-color-themes.use-case';

@Injectable()
export class GetEffectiveColorThemeUseCase {
  constructor(
    private readonly getAppearanceSettingsUseCase: GetAppearanceSettingsUseCase,
    private readonly listAvailableColorThemesUseCase: ListAvailableColorThemesUseCase,
    private readonly builtInRegistry: AppearanceBuiltInRegistryService,
    private readonly colorThemeResolver: AppearanceColorThemeResolverService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ResolvedColorTheme> {
    this.logger.info('getEffectiveColorThemeUseCase input={}');
    const settings = await this.getAppearanceSettingsUseCase.execute();
    const manifest = (await this.findColorThemeManifest(settings.colorThemeId)) ?? this.builtInRegistry.listColorThemes()[0];
    const result = this.colorThemeResolver.resolve(manifest);
    this.logger.info(`getEffectiveColorThemeUseCase completed id=${result.id}`);
    return result;
  }

  private async findColorThemeManifest(id: string): Promise<ColorThemeManifest | null> {
    const themes = await this.listAvailableColorThemesUseCase.execute();
    return themes.find((theme) => theme.id === id) ?? null;
  }
}
