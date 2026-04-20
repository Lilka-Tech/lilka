import { Injectable, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { createTRPCProxyClient, httpLink } from '@trpc/client';
import { PinoLogger } from 'nestjs-pino';
import { ImportPackageUseCase } from '@/server/lilka/packages/domain/use-cases/import-package.use-case';
import type { LilkaPackage } from '@/server/shared/domain/schemas/package-schemas';
import { LilkaPackageSchema } from '@/server/shared/domain/schemas/package-schemas';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { MarketplaceContract } from '../../domain/contracts/marketplace.contract';
import type {
  BrowseListingsInput,
  BrowseListingsOutput,
  InstallPackageInput,
  InstallPackageOutput,
  ListingDetail,
  PublishListingInput,
  PublishListingOutput,
  SearchListingsInput,
} from '../../domain/types/marketplace.types';
import type { AppRouter } from '../trpc/marketplace-server';

@Injectable()
export class MarketplaceHttpAdapter implements MarketplaceContract {
  private readonly client: ReturnType<typeof createTRPCProxyClient<AppRouter>>;

  constructor(
    private readonly envAdapter: EnvAdapter,
    private readonly logger: PinoLogger,
    private readonly importPackageUseCase: ImportPackageUseCase,
  ) {
    this.client = createTRPCProxyClient<AppRouter>({
      links: [
        httpLink({
          url: `${this.envAdapter.marketplaceUrl}/trpc`,
        }),
      ],
    });
  }

  private get listings() {
    return this.client.listingRouter;
  }

  async listListings(input: BrowseListingsInput): Promise<BrowseListingsOutput> {
    return this.call(this.listings.browseListings.query(input), 'listListings');
  }

  async searchListings(input: SearchListingsInput): Promise<BrowseListingsOutput> {
    const { listings, total, page } = await this.listListings({
      page: 1,
      limit: input.limit ?? 20,
      type: input.type,
    });

    const query = input.query.trim().toLowerCase();
    if (!query) return { listings, total, page };

    const filtered = listings.filter((listing) => {
      const haystack = [listing.title, listing.description, ...listing.tags].join(' ').toLowerCase();
      return haystack.includes(query);
    });

    return { listings: filtered, total: filtered.length, page };
  }

  async getListing(listingId: string): Promise<ListingDetail> {
    const result = await this.call(this.listings.getListingById.query(listingId), 'getListing');

    if (!result) {
      throw new InternalServerErrorException(`Listing not found: ${listingId}`);
    }

    return result as unknown as ListingDetail;
  }

  async publishListing(input: PublishListingInput): Promise<PublishListingOutput> {
    const created = await this.call(this.listings.createListing.mutate(input), 'publishListing');
    await this.call(this.listings.publishListing.mutate({ id: created.id }), 'publishListing');

    return this.getListing(created.id);
  }

  async downloadPackage(listingId: string): Promise<Record<string, unknown>> {
    return this.call(this.listings.downloadPackage.query(listingId), 'downloadPackage');
  }

  async installPackage(input: InstallPackageInput): Promise<InstallPackageOutput> {
    const rawPackage = await this.downloadPackage(input.listingId);
    const lilkaPackage = this.validatePackage(rawPackage);

    const result = await this.importPackageUseCase.execute(lilkaPackage);

    return {
      success: true,
      createdIds: result.createdIds,
      warnings: result.warnings,
    };
  }

  private validatePackage(pkg: unknown): LilkaPackage {
    const parsed = LilkaPackageSchema.safeParse(pkg);
    if (parsed.success) return parsed.data;

    this.logger.error(`installPackage validation failed: ${parsed.error.message}`);
    throw new InternalServerErrorException(`Marketplace returned an invalid package: ${parsed.error.message}`);
  }

  private async call<T>(promise: Promise<T>, procedure: string): Promise<T> {
    const [data, error] = await ResultHelper.wrap(promise);
    if (error) this.handleError(procedure, error);
    return data!;
  }

  private handleError(procedure: string, err: unknown): never {
    const errorMessage = err instanceof Error ? err.message : String(err);

    this.logger.error(`marketplace ${procedure} error: ${errorMessage}`);

    throw new ServiceUnavailableException(`Marketplace request failed: ${errorMessage}`);
  }
}
