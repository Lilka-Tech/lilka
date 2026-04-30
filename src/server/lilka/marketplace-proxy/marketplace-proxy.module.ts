import { Module } from '@nestjs/common';
import { AppearanceModule } from '../appearance/appearance.module';
import { PackagesModule } from '../packages/packages.module';
import { MarketplaceContract } from './domain/contracts/marketplace.contract';
import { MarketplaceRouter } from './inbound/routers/marketplace.router';
import { MarketplaceHttpAdapter } from './outbound/adapters/marketplace.adapter';

@Module({
  imports: [PackagesModule, AppearanceModule],
  providers: [
    MarketplaceRouter,
    MarketplaceHttpAdapter,
    {
      provide: MarketplaceContract,
      useExisting: MarketplaceHttpAdapter,
    },
  ],
  exports: [MarketplaceContract],
})
export class MarketplaceProxyModule {}
