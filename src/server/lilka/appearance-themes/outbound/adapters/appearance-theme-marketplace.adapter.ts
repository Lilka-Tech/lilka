import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeMarketplaceContract } from '../../domain/contracts/appearance-theme-marketplace.contract';
import type { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';
import { AppearanceThemeMarketplaceMapper } from '../mappers/appearance-theme-marketplace.mapper';
import { MarketplaceAppearanceThemePayloadSchema } from '../types/marketplace-appearance-theme.type';

@Injectable()
export class AppearanceThemeMarketplaceAdapter implements AppearanceThemeMarketplaceContract {
  constructor(
    private readonly httpPort: HttpPort,
    private readonly env: EnvAdapter,
    private readonly mapper: AppearanceThemeMarketplaceMapper,
    @InjectPinoLogger(AppearanceThemeMarketplaceAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async download(marketplaceId: UUID) {
    this.logger.info(`Downloading marketplace appearance theme ${marketplaceId}`);

    const [response, error] = await this.httpPort.get<unknown>({
      url: `${this.env.marketplaceUrl}/appearance-themes/${encodeURIComponent(marketplaceId)}`,
    });

    if (error || !response) throw new ServiceUnavailableException('Marketplace appearance theme download failed');

    const parsed = MarketplaceAppearanceThemePayloadSchema.safeParse(response.body);

    if (!parsed.success) throw new ServiceUnavailableException(`Marketplace returned invalid appearance theme: ${parsed.error.message}`);

    const theme = this.mapper.toTheme(parsed.data);

    this.logger.info(`Marketplace appearance theme downloaded id ${theme.marketplaceId}`);

    return theme;
  }

  async publish(theme: AppearanceThemeEntity) {
    this.logger.info(`Publishing appearance theme to marketplace id ${theme.id}`);

    const [response, error] = await this.httpPort.post<unknown>({
      url: `${this.env.marketplaceUrl}/appearance-themes`,
      body: this.mapper.toPublishPayload(theme),
    });

    if (error || !response) throw new ServiceUnavailableException('Marketplace appearance theme publish failed');

    const parsed = MarketplaceAppearanceThemePayloadSchema.safeParse(response.body);

    if (!parsed.success) throw new ServiceUnavailableException(`Marketplace returned invalid published appearance theme: ${parsed.error.message}`);

    const publishedTheme = this.mapper.toTheme(parsed.data);

    this.logger.info(`Appearance theme published to marketplace id ${publishedTheme.marketplaceId}`);

    return publishedTheme;
  }
}
