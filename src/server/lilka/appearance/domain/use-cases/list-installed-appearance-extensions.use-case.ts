import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { InstalledAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from '../services/appearance-built-in-registry.service';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class ListInstalledAppearanceExtensionsUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly builtInRegistry: AppearanceBuiltInRegistryService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<InstalledAppearanceExtension[]> {
    this.logger.info('listInstalledAppearanceExtensionsUseCase input={}');
    const installed = await this.repository.listInstalledExtensions();
    const result = [
      ...this.builtInRegistry.listInstalledExtensions(),
      ...installed.map((extension) => AppearanceManifestService.extensionToManifest(extension)),
    ];
    this.logger.info(`listInstalledAppearanceExtensionsUseCase completed count=${result.length}`);
    return result;
  }
}
