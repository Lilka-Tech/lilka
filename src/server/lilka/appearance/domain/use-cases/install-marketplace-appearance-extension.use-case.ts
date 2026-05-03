import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppearanceMarketplaceCatalogContract } from '../contracts/appearance-marketplace-catalog.contract';
import type { ImportLocalAppearanceExtensionResult, InstallMarketplaceAppearanceExtensionInputType } from '../dtos/appearance.dto';
import { ListInstalledAppearanceExtensionsUseCase } from './list-installed-appearance-extensions.use-case';
import { UpsertInstalledAppearanceExtensionUseCase } from './upsert-installed-appearance-extension.use-case';

@Injectable()
export class InstallMarketplaceAppearanceExtensionUseCase {
  constructor(
    private readonly marketplaceCatalog: AppearanceMarketplaceCatalogContract,
    private readonly listInstalledAppearanceExtensionsUseCase: ListInstalledAppearanceExtensionsUseCase,
    private readonly upsertInstalledAppearanceExtensionUseCase: UpsertInstalledAppearanceExtensionUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: InstallMarketplaceAppearanceExtensionInputType): Promise<ImportLocalAppearanceExtensionResult> {
    this.logger.info(`installMarketplaceAppearanceExtensionUseCase input=${input.id}`);
    const candidate = await this.marketplaceCatalog.findInstallCandidate(input.id);
    if (!candidate) throw new NotFoundException('Marketplace appearance extension not found');

    const existingExtension = (await this.listInstalledAppearanceExtensionsUseCase.execute()).find((extension) => extension.id === input.id);
    if (existingExtension && candidate.installedExtension) {
      const extension = await this.upsertInstalledAppearanceExtensionUseCase.execute(candidate.installedExtension);
      this.logger.info(`installMarketplaceAppearanceExtensionUseCase completed refreshed=true id=${input.id}`);
      return {
        extension,
        warnings: ['Appearance extension is already installed.', ...(candidate.warnings ?? [])],
      };
    }
    if (existingExtension) {
      this.logger.info(`installMarketplaceAppearanceExtensionUseCase completed alreadyInstalled=true id=${input.id}`);
      return {
        extension: existingExtension,
        warnings: ['Appearance extension is already installed.'],
      };
    }

    if (!candidate.extension.compatible) {
      throw new BadRequestException(candidate.extension.installUnavailableReason ?? 'Marketplace appearance extension is not compatible');
    }
    if (!candidate.extension.installable || !candidate.installedExtension) {
      throw new BadRequestException(candidate.extension.installUnavailableReason ?? 'Marketplace appearance extension install is not available yet');
    }
    const extension = await this.upsertInstalledAppearanceExtensionUseCase.execute(candidate.installedExtension);
    this.logger.info(`installMarketplaceAppearanceExtensionUseCase completed id=${extension.id}`);
    return {
      extension,
      warnings: candidate.warnings ?? [],
    };
  }
}
