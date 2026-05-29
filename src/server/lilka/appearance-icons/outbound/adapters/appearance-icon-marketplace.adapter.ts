import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import { AppearanceIconMarketplaceContract } from '../../domain/contracts/appearance-icon-marketplace.contract';
import type { AppearanceIconEntity } from '../../domain/entities/appearance-icon.entity';
import { AppearanceIconMarketplaceMapper } from '../mappers/appearance-icon-marketplace.mapper';
import { MarketplaceAppearanceIconPayloadSchema } from '../types/marketplace-appearance-icon.type';

@Injectable()
export class AppearanceIconMarketplaceAdapter implements AppearanceIconMarketplaceContract {
  constructor(
    private readonly httpPort: HttpPort,
    private readonly env: EnvAdapter,
    private readonly mapper: AppearanceIconMarketplaceMapper,
    @InjectPinoLogger(AppearanceIconMarketplaceAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async download(marketplaceId: string) {
    this.logger.info(`Downloading marketplace appearance icon ${marketplaceId}`);

    const [response, error] = await this.httpPort.get<unknown>({
      url: `${this.env.marketplaceUrl}/appearance-icons/${encodeURIComponent(marketplaceId)}`,
    });

    if (error || !response) throw new ServiceUnavailableException('Marketplace appearance icon download failed');

    const parsed = MarketplaceAppearanceIconPayloadSchema.safeParse(response.body);

    if (!parsed.success) throw new ServiceUnavailableException(`Marketplace returned invalid appearance icon: ${parsed.error.message}`);

    const icon = this.mapper.toIcon(parsed.data);

    this.logger.info(`Marketplace appearance icon downloaded id=${icon.marketplaceId}`);

    return icon;
  }

  async publish(icon: AppearanceIconEntity) {
    this.logger.info(`Publishing appearance icon to marketplace id=${icon.id}`);

    const [response, error] = await this.httpPort.post<unknown>({
      url: `${this.env.marketplaceUrl}/appearance-icons`,
      body: this.mapper.toPublishPayload(icon),
    });

    if (error || !response) throw new ServiceUnavailableException('Marketplace appearance icon publish failed');

    const parsed = MarketplaceAppearanceIconPayloadSchema.safeParse(response.body);

    if (!parsed.success) throw new ServiceUnavailableException(`Marketplace returned invalid published appearance icon: ${parsed.error.message}`);

    const publishedIcon = this.mapper.toIcon(parsed.data);

    this.logger.info(`Appearance icon published to marketplace id=${publishedIcon.marketplaceId}`);

    return publishedIcon;
  }
}
