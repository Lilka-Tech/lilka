import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ProductIconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { GetAppearanceSettingsUseCase } from './get-appearance-settings.use-case';
import { ListAvailableProductIconThemesUseCase } from './list-available-product-icon-themes.use-case';

@Injectable()
export class GetEffectiveProductIconThemeUseCase {
  constructor(
    private readonly getAppearanceSettingsUseCase: GetAppearanceSettingsUseCase,
    private readonly listAvailableProductIconThemesUseCase: ListAvailableProductIconThemesUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ProductIconThemeManifest | null> {
    this.logger.info('getEffectiveProductIconThemeUseCase input={}');
    const settings = await this.getAppearanceSettingsUseCase.execute();
    if (!settings.productIconThemeId) {
      this.logger.info('getEffectiveProductIconThemeUseCase completed id=null');
      return null;
    }
    const themes = await this.listAvailableProductIconThemesUseCase.execute();
    const result = themes.find((theme) => theme.id === settings.productIconThemeId) ?? null;
    this.logger.info(`getEffectiveProductIconThemeUseCase completed id=${result?.id ?? 'null'}`);
    return result;
  }
}
