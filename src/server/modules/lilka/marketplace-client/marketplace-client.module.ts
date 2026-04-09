import { Module } from '@nestjs/common';
import { MarketplaceClientService } from './domain/services/marketplace-client.service';
import { MarketplaceClientRouter } from './inbound/routers/marketplace-client.router';

@Module({
  providers: [MarketplaceClientRouter, MarketplaceClientService],
  exports: [MarketplaceClientService],
})
export class MarketplaceClientModule {}
