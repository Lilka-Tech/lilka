import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from '../services/appearance-built-in-registry.service';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class ListAvailableIconThemesUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly builtInRegistry: AppearanceBuiltInRegistryService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<IconThemeManifest[]> {
    this.logger.info('listAvailableIconThemesUseCase input={}');
    const installedExtensions = await this.repository.listInstalledExtensions();
    const installedExtensionThemes = installedExtensions.flatMap((extension) => extension.iconThemes);
    const storedIconThemes = (await this.repository.listIconThemes()).map((theme) => AppearanceManifestService.iconThemeEntityToManifest(theme));
    const result = AppearanceManifestService.dedupeById([...this.builtInRegistry.listIconThemes(), ...installedExtensionThemes, ...storedIconThemes]);
    this.logger.info(`listAvailableIconThemesUseCase completed count=${result.length}`);
    return result;
  }
}
