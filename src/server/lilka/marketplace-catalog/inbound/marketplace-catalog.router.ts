import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { MarketplaceCatalogService } from '../domain/marketplace-catalog.service';
import {
  type BrowseMarketplaceCatalogInput,
  BrowseMarketplaceCatalogInputSchema,
  type DownloadMarketplacePackageInput,
  DownloadMarketplacePackageInputSchema,
  DownloadMarketplacePackageOutputSchema,
  MarketplaceCatalogEntriesSchema,
} from '../domain/marketplace-catalog.schema';

@Router()
export class MarketplaceCatalogRouter {
  constructor(private readonly catalog: MarketplaceCatalogService) {}

  @Query({ input: BrowseMarketplaceCatalogInputSchema, output: MarketplaceCatalogEntriesSchema })
  browseMarketplaceCatalog(@Input() input: BrowseMarketplaceCatalogInput) {
    return this.catalog.browse(input);
  }

  @Mutation({ input: DownloadMarketplacePackageInputSchema, output: DownloadMarketplacePackageOutputSchema })
  downloadMarketplacePackage(@Input() input: DownloadMarketplacePackageInput) {
    return this.catalog.download(input);
  }
}
