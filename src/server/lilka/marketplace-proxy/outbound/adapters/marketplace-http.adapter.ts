import { Injectable, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ImportPackageUseCase } from '@/server/lilka/packages/domain/use-cases/import-package.use-case';
import type { LilkaPackage } from '@/server/shared/domain/schemas/package-schemas';
import { LilkaPackageSchema } from '@/server/shared/domain/schemas/package-schemas';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { HttpPort } from '@/server/shared/ports/http.port';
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

type TrpcSuccessEnvelope<T> = { result: { data: T } };
type TrpcErrorEnvelope = { error: { message: string; code?: number; data?: unknown } };
type TrpcEnvelope<T> = TrpcSuccessEnvelope<T> | TrpcErrorEnvelope;

/**
 * HTTP adapter that translates `MarketplaceContract` calls into tRPC HTTP
 * requests against the standalone marketplace server (port 3001).
 *
 * Wire format notes (probed against the running marketplace server):
 * - Queries are GET `?input=<urlencoded-json>`; responses are
 *   `{ result: { data: <payload> } }`.
 * - Mutations are POST with the raw input as the JSON body.
 * - Errors come back as `{ error: { message, code, data } }` with an
 *   appropriate HTTP status.
 *
 * Install is not a thin proxy: it fetches the package via
 * `listingRouter.downloadPackage` then hands it to the local
 * `ImportPackageUseCase`, which persists entities into lilka's SQLite
 * inside a single DB transaction.
 */
@Injectable()
export class MarketplaceHttpAdapter extends MarketplaceContract {
  private readonly baseUrl: string;

  constructor(
    private readonly httpPort: HttpPort,
    private readonly envAdapter: EnvAdapter,
    private readonly logger: PinoLogger,
    private readonly importPackageUseCase: ImportPackageUseCase,
  ) {
    super();
    this.baseUrl = this.envAdapter.marketplaceUrl;
  }

  async listListings(input: BrowseListingsInput): Promise<BrowseListingsOutput> {
    return this.query<BrowseListingsOutput>('listingRouter.browseListings', input);
  }

  async searchListings(input: SearchListingsInput): Promise<BrowseListingsOutput> {
    const browseInput: BrowseListingsInput = {
      page: 1,
      limit: input.limit ?? 20,
      type: input.type,
    };
    const { listings, total, page } = await this.query<BrowseListingsOutput>('listingRouter.browseListings', browseInput);
    const q = input.query.trim().toLowerCase();
    if (q.length === 0) return { listings, total, page };
    const filtered = listings.filter((listing) => {
      const haystack = [listing.title, listing.description, ...listing.tags].join(' ').toLowerCase();
      return haystack.includes(q);
    });
    return { listings: filtered, total: filtered.length, page };
  }

  async getListing(listingId: string): Promise<ListingDetail> {
    return this.query<ListingDetail>('listingRouter.getListingById', listingId);
  }

  async publishListing(input: PublishListingInput): Promise<PublishListingOutput> {
    // Marketplace's listingRouter.createListing returns the full listing;
    // publishListing takes `{ id }` and returns `{ success }`. To keep the
    // proxy contract returning a ListingDetail we re-fetch after publishing.
    const created = await this.mutation<PublishListingOutput>('listingRouter.createListing', input);
    await this.mutation<{ success: boolean }>('listingRouter.publishListing', { id: created.id });
    return this.getListing(created.id);
  }

  async downloadPackage(listingId: string): Promise<Record<string, unknown>> {
    return this.query<Record<string, unknown>>('listingRouter.downloadPackage', listingId);
  }

  async installPackage(input: InstallPackageInput): Promise<InstallPackageOutput> {
    const rawPackage = await this.downloadPackage(input.listingId);
    const parsed = LilkaPackageSchema.safeParse(rawPackage);
    if (!parsed.success) {
      this.logger.error(`installPackage validation failed: ${parsed.error.message}`);
      throw new InternalServerErrorException(`Marketplace returned an invalid package: ${parsed.error.message}`);
    }
    const lilkaPackage: LilkaPackage = parsed.data;
    const result = await this.importPackageUseCase.execute(lilkaPackage);
    return {
      success: true,
      createdIds: result.createdIds,
      warnings: result.warnings,
    };
  }

  private async query<T>(procedure: string, input: unknown): Promise<T> {
    this.ensureConfigured();
    const url = `${this.baseUrl}/trpc/${procedure}`;
    const response = await this.httpPort.get<TrpcEnvelope<T>>({
      url,
      query: { input: JSON.stringify(input) },
      timeout: 15_000,
    });
    return this.unwrap<T>(procedure, response);
  }

  private async mutation<T>(procedure: string, input: unknown): Promise<T> {
    this.ensureConfigured();
    const url = `${this.baseUrl}/trpc/${procedure}`;
    const response = await this.httpPort.post<TrpcEnvelope<T>>({
      url,
      body: input,
      timeout: 15_000,
    });
    return this.unwrap<T>(procedure, response);
  }

  private unwrap<T>(procedure: string, response: Awaited<ReturnType<HttpPort['get']>>): T {
    const [httpResponse, error] = response;
    if (error !== null || httpResponse === null) {
      this.logger.error(`marketplace ${procedure} HTTP error: ${error?.message ?? 'unknown'}`);
      throw new ServiceUnavailableException(`Marketplace request failed: ${error?.message ?? 'unknown'}`);
    }
    const envelope = httpResponse.body as unknown as TrpcEnvelope<T>;
    if ('error' in envelope) {
      this.logger.error(`marketplace ${procedure} returned error: ${envelope.error.message}`);
      throw new InternalServerErrorException(envelope.error.message);
    }
    return envelope.result.data;
  }

  private ensureConfigured(): void {
    if (!this.baseUrl) {
      throw new ServiceUnavailableException('Marketplace is not configured (MARKETPLACE_API_URL missing)');
    }
  }
}
