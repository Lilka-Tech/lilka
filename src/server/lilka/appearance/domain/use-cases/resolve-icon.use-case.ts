import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ResolvedIcon, ResolveIconInput } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceInstalledAssetHydratorContract } from '../contracts/appearance-installed-asset-hydrator.contract';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceIconThemeResolverService } from '../services/appearance-icon-theme-resolver.service';
import { AppearanceManifestService } from '../services/appearance-manifest.service';
import { GetEffectiveIconThemeForSpaceUseCase } from './get-effective-icon-theme-for-space.use-case';

@Injectable()
export class ResolveIconUseCase {
  constructor(
    private readonly getEffectiveIconThemeForSpaceUseCase: GetEffectiveIconThemeForSpaceUseCase,
    private readonly iconThemeResolver: AppearanceIconThemeResolverService,
    private readonly installedAssetHydrator: AppearanceInstalledAssetHydratorContract,
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: ResolveIconInput): Promise<ResolvedIcon> {
    this.logger.info(`resolveIconUseCase input=${input.space}:${input.kind}:${input.name}`);
    const theme = await this.getEffectiveIconThemeForSpaceUseCase.execute(input.space);
    const installedExtensions = (await this.repository.listInstalledExtensions()).map((extension) => AppearanceManifestService.extensionToManifest(extension));
    const result = await this.installedAssetHydrator.hydrate({
      icon: this.iconThemeResolver.resolve(input, theme),
      theme,
      installedExtensions,
    });
    this.logger.info(`resolveIconUseCase completed type=${result.type}`);
    return result;
  }
}
