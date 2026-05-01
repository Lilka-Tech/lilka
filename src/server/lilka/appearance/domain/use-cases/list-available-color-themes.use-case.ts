import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ColorThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from '../services/appearance-built-in-registry.service';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class ListAvailableColorThemesUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly builtInRegistry: AppearanceBuiltInRegistryService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ColorThemeManifest[]> {
    this.logger.info('listAvailableColorThemesUseCase input={}');
    const installedExtensions = await this.repository.listInstalledExtensions();
    const installedExtensionThemes = installedExtensions.flatMap((extension) => extension.colorThemes);
    const storedThemes = (await this.repository.listThemes()).map((theme) => AppearanceManifestService.themeEntityToManifest(theme));
    const result = AppearanceManifestService.dedupeById([...this.builtInRegistry.listColorThemes(), ...installedExtensionThemes, ...storedThemes]);
    this.logger.info(`listAvailableColorThemesUseCase completed count=${result.length}`);
    return result;
  }
}
