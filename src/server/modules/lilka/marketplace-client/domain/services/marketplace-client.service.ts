import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { HttpPort } from '@/server/shared/common/helpers/ports/http.port';
import type {
  BrowseListingsInput,
  BrowseListingsOutput,
  CreateListingInput,
  ListingOutput,
  MarketplaceUserOutput,
  SellerProfileOutput,
  UpdateListingInput,
  UpdateProfileInput,
} from '@/server/shared/schemas';

@Injectable()
export class MarketplaceClientService {
  private readonly baseUrl: string | undefined;

  constructor(private readonly httpPort: HttpPort) {
    this.baseUrl = process.env.MARKETPLACE_API_URL;
  }

  private ensureConfigured(): string {
    if (!this.baseUrl) throw new ServiceUnavailableException('Marketplace not configured');
    return this.baseUrl;
  }

  private authHeaders(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  async browseListings(token: string, input: BrowseListingsInput): Promise<BrowseListingsOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<BrowseListingsOutput>({
      url: `${base}/trpc/listingRouter.browseListings`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(input) },
    });
    return response.body;
  }

  async getListingById(token: string, id: string): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<ListingOutput>({
      url: `${base}/trpc/listingRouter.getListingById`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(id) },
    });
    return response.body;
  }

  async getMyListings(token: string): Promise<ListingOutput[]> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<ListingOutput[]>({
      url: `${base}/trpc/listingRouter.getMyListings`,
      headers: this.authHeaders(token),
    });
    return response.body;
  }

  async createListing(token: string, data: CreateListingInput): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.createListing`,
      headers: this.authHeaders(token),
      body: { json: data },
    });
    return response.body;
  }

  async updateListing(token: string, data: UpdateListingInput): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.updateListing`,
      headers: this.authHeaders(token),
      body: { json: data },
    });
    return response.body;
  }

  async publishListing(token: string, id: string): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.publishListing`,
      headers: this.authHeaders(token),
      body: { json: id },
    });
    return response.body;
  }

  async unlistListing(token: string, id: string): Promise<ListingOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<ListingOutput>({
      url: `${base}/trpc/listingRouter.unlistListing`,
      headers: this.authHeaders(token),
      body: { json: id },
    });
    return response.body;
  }

  async deleteListing(token: string, id: string): Promise<void> {
    const base = this.ensureConfigured();
    await this.httpPort.post({
      url: `${base}/trpc/listingRouter.deleteListing`,
      headers: this.authHeaders(token),
      body: { json: id },
    });
  }

  async downloadPackage(token: string, id: string): Promise<Record<string, any>> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<Record<string, any>>({
      url: `${base}/trpc/listingRouter.downloadPackage`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(id) },
    });
    return response.body;
  }

  async getMyProfile(token: string): Promise<MarketplaceUserOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<MarketplaceUserOutput>({
      url: `${base}/trpc/marketplaceUserRouter.getMyProfile`,
      headers: this.authHeaders(token),
    });
    return response.body;
  }

  async updateMyProfile(token: string, data: UpdateProfileInput): Promise<MarketplaceUserOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.post<MarketplaceUserOutput>({
      url: `${base}/trpc/marketplaceUserRouter.updateMyProfile`,
      headers: this.authHeaders(token),
      body: { json: data },
    });
    return response.body;
  }

  async getSellerProfile(token: string, sellerId: string): Promise<SellerProfileOutput> {
    const base = this.ensureConfigured();
    const response = await this.httpPort.get<SellerProfileOutput>({
      url: `${base}/trpc/marketplaceUserRouter.getSellerProfile`,
      headers: this.authHeaders(token),
      query: { input: JSON.stringify(sellerId) },
    });
    return response.body;
  }
}
