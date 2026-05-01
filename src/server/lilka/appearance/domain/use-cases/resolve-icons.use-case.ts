import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceSpace, IconThemeManifest, ResolvedIcon, ResolveIconsInput } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceInstalledAssetHydratorContract } from '../contracts/appearance-installed-asset-hydrator.contract';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceIconThemeResolverService } from '../services/appearance-icon-theme-resolver.service';
import { AppearanceManifestService } from '../services/appearance-manifest.service';
import { GetEffectiveIconThemeForSpaceUseCase } from './get-effective-icon-theme-for-space.use-case';

@Injectable()
export class ResolveIconsUseCase {
  constructor(
    private readonly getEffectiveIconThemeForSpaceUseCase: GetEffectiveIconThemeForSpaceUseCase,
    private readonly iconThemeResolver: AppearanceIconThemeResolverService,
    private readonly installedAssetHydrator: AppearanceInstalledAssetHydratorContract,
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: ResolveIconsInput): Promise<ResolvedIcon[]> {
    this.logger.info(`resolveIconsUseCase input=count:${input.icons.length}`);
    const themesBySpace = new Map<AppearanceSpace, IconThemeManifest>();
    const installedExtensions = (await this.repository.listInstalledExtensions()).map((extension) => AppearanceManifestService.extensionToManifest(extension));
    const result: ResolvedIcon[] = [];
    for (const icon of input.icons) {
      const theme = themesBySpace.get(icon.space) ?? (await this.getEffectiveIconThemeForSpaceUseCase.execute(icon.space));
      themesBySpace.set(icon.space, theme);
      result.push(
        await this.installedAssetHydrator.hydrate({
          icon: this.iconThemeResolver.resolve(icon, theme),
          theme,
          installedExtensions,
        }),
      );
    }
    this.logger.info(`resolveIconsUseCase completed count=${result.length}`);
    return result;
  }
}
