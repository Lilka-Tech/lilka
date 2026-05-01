import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { InstalledAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class UpsertInstalledAppearanceExtensionUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(extension: InstalledAppearanceExtension): Promise<InstalledAppearanceExtension> {
    this.logger.info(`upsertInstalledAppearanceExtensionUseCase input=${extension.id}`);
    const saved = await this.repository.saveExtension(
      this.repository.createExtension({
        id: extension.id,
        publisher: extension.publisher ?? null,
        name: extension.name,
        version: extension.version ?? null,
        displayName: extension.displayName ?? null,
        source: extension.source,
        iconThemes: extension.iconThemes,
        colorThemes: extension.colorThemes,
        productIconThemes: extension.productIconThemes ?? [],
        installedPath: extension.installedPath ?? null,
        enabled: extension.enabled,
      }),
    );
    const result = AppearanceManifestService.extensionToManifest(saved);
    this.logger.info(`upsertInstalledAppearanceExtensionUseCase completed id=${result.id}`);
    return result;
  }
}
