import { Injectable, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { createTRPCProxyClient, httpLink } from '@trpc/client';
import { PinoLogger } from 'nestjs-pino';
import { AppearanceArtifactImporterContract } from '@/server/lilka/appearance/domain/contracts/appearance-artifact-importer.contract';
import { ImportPackageUseCase } from '@/server/lilka/packages/domain/use-cases/import-package.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import type { MarketplaceArtifact, ParsedMarketplaceArtifact } from '@/server/shared/schemas/marketplace-artifact-schemas';
import { MarketplaceArtifactSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';
import type { LilkaPackage } from '@/server/shared/schemas/package-schemas';
import { LilkaPackageSchema } from '@/server/shared/schemas/package-schemas';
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
} from '../../domain/dtos/marketplace.dto';
import type { AppRouter } from '../trpc/marketplace-server';

@Injectable()
export class MarketplaceHttpAdapter implements MarketplaceContract {
  private readonly client: ReturnType<typeof createTRPCProxyClient<AppRouter>>;

  constructor(
    private readonly envAdapter: EnvAdapter,
    private readonly logger: PinoLogger,
    private readonly importPackageUseCase: ImportPackageUseCase,
    private readonly appearanceArtifactImporter: AppearanceArtifactImporterContract,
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

  async downloadPackage(listingId: string): Promise<MarketplaceArtifact> {
    return this.call(this.listings.downloadPackage.query(listingId), 'downloadPackage');
  }

  async installPackage(input: InstallPackageInput): Promise<InstallPackageOutput> {
    const artifact = this.validateArtifact(await this.downloadPackage(input.listingId));

    if (artifact.type === 'theme' || artifact.type === 'iconTheme') {
      const result = await this.appearanceArtifactImporter.importMarketplaceArtifact(artifact, input.listingId);
      return {
        success: true,
        type: artifact.type,
        createdIds: {},
        warnings: result.warnings,
        appliedAppearanceId: result.id,
      };
    }

    const lilkaPackage = this.validatePackage(artifact);
    const result = await this.importPackageUseCase.execute(lilkaPackage);

    return {
      success: true,
      type: lilkaPackage.type,
      createdIds: result.createdIds,
      warnings: result.warnings,
      appliedAppearanceId: null,
    };
  }

  private validateArtifact(pkg: unknown): ParsedMarketplaceArtifact {
    const parsed = MarketplaceArtifactSchema.safeParse(pkg);
    if (parsed.success) return parsed.data;

    this.logger.error(`installPackage artifact validation failed: ${parsed.error.message}`);
    throw new InternalServerErrorException(`Marketplace returned an invalid artifact: ${parsed.error.message}`);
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
    if (data === undefined || data === null) {
      throw new ServiceUnavailableException(`Marketplace request failed: ${procedure} returned no data`);
    }
    return data;
  }

  private handleError(procedure: string, err: unknown): never {
    const errorMessage = err instanceof Error ? err.message : String(err);

    this.logger.error(`marketplace ${procedure} error: ${errorMessage}`);

    throw new ServiceUnavailableException(`Marketplace request failed: ${errorMessage}`);
  }
}
