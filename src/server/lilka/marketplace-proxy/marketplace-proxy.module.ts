import { Module } from '@nestjs/common';
import { PackagesModule } from '../packages/packages.module';
import { MarketplaceContract } from './domain/contracts/marketplace.contract';
import { MarketplaceRouter } from './inbound/routers/marketplace.router';
import { MarketplaceHttpAdapter } from './outbound/adapters/marketplace-http.adapter';

/**
 * Lilka-side proxy module that surfaces marketplace procedures on lilka's
 * AppRouter. The standalone marketplace server owns listings, publishing,
 * and package downloads; this module forwards calls over HTTP and composes
 * `installPackage` with the local `PackageImportService` so imported
 * bundles land in lilka's SQLite.
 */
@Module({
  imports: [PackagesModule],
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
