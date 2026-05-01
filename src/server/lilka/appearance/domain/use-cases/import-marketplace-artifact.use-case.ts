import { BadRequestException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ImportMarketplaceArtifactResult, MarketplaceArtifactInput } from '../dtos/appearance.dto';
import { CreateIconThemeUseCase } from './create-icon-theme.use-case';
import { CreateThemeUseCase } from './create-theme.use-case';

@Injectable()
export class ImportMarketplaceArtifactUseCase {
  constructor(
    private readonly createThemeUseCase: CreateThemeUseCase,
    private readonly createIconThemeUseCase: CreateIconThemeUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(artifact: MarketplaceArtifactInput, sourceListingId?: string | null): Promise<ImportMarketplaceArtifactResult> {
    this.logger.info(`importMarketplaceArtifactUseCase input=${artifact.type}`);
    if (artifact.type === 'theme') {
      const theme = await this.createThemeUseCase.execute({ ...artifact, sourceListingId, apply: true });
      this.logger.info(`importMarketplaceArtifactUseCase completed type=theme id=${theme.id}`);
      return { type: 'theme', id: theme.id, warnings: [] };
    }
    if (artifact.type === 'iconTheme') {
      const iconTheme = await this.createIconThemeUseCase.execute({ ...artifact, sourceListingId, apply: true });
      this.logger.info(`importMarketplaceArtifactUseCase completed type=iconTheme id=${iconTheme.id}`);
      return { type: 'iconTheme', id: iconTheme.id, warnings: [] };
    }
    throw new BadRequestException(`Unsupported appearance artifact type: ${artifact.type}`);
  }
}
