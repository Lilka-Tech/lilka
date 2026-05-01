import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ProductIconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class ListAvailableProductIconThemesUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ProductIconThemeManifest[]> {
    this.logger.info('listAvailableProductIconThemesUseCase input={}');
    const installedExtensions = await this.repository.listInstalledExtensions();
    const installedExtensionThemes = installedExtensions.flatMap((extension) => extension.productIconThemes ?? []);
    const result = AppearanceManifestService.dedupeById(installedExtensionThemes);
    this.logger.info(`listAvailableProductIconThemesUseCase completed count=${result.length}`);
    return result;
  }
}
