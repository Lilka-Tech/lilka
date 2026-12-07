import { BadRequestException, Body, Controller, Delete, Get, Headers, Inject, Param, Post, Query } from '@nestjs/common';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';
import type { MarketplaceArtifactMetadata, MarketplaceArtifactType } from '../domain/entities/marketplace.entities';
import type { ApiKeyScope } from '../domain/services/api-key.service';
import { API_KEY_SCOPES, ApiKeyService } from '../domain/services/api-key.service';
import { MarketplaceService } from '../domain/services/marketplace.service';
import { MarketplacePackageDeliveryService } from '../domain/services/marketplace-package-delivery.service';
import { MarketplacePaymentProviderService } from '../domain/services/marketplace-payment-provider.service';

@Controller('v1/marketplace')
export class MarketplaceController {
  constructor(
    @Inject(MarketplaceService) private readonly marketplace: MarketplaceService,
    @Inject(MarketplacePackageDeliveryService) private readonly packages: MarketplacePackageDeliveryService,
    @Inject(ApiKeyService) private readonly keys: ApiKeyService,
    @Inject(RestTenantContextService) private readonly context: RestTenantContextService,
    @Inject(MarketplacePaymentProviderService) private readonly payments: MarketplacePaymentProviderService,
  ) {}
  @Get('listings') browseListings(
    @Query('artifactType') artifactType?: MarketplaceArtifactType,
    @Query('query') query?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit === undefined ? undefined : Number(limit);
    if (parsedLimit !== undefined && (!Number.isFinite(parsedLimit) || parsedLimit <= 0)) throw new BadRequestException('limit must be a positive number');
    return this.marketplace.browseListings({
      artifactType,
      query,
      limit: parsedLimit === undefined ? undefined : Math.min(Math.floor(parsedLimit), 100),
    });
  }
  @Get('listings/:id') getListing(@Param('id') id: string) {
    return this.marketplace.getListing(id);
  }
  @Get('artifacts/:artifactType/:artifactRef/versions') listArtifactVersions(
    @Param('artifactType') artifactType: MarketplaceArtifactType,
    @Param('artifactRef') artifactRef: string,
  ) {
    return this.marketplace.listArtifactVersions(artifactType, artifactRef);
  }
  @Get('revocations') revocations() {
    return this.marketplace.revocations();
  }
  @Post('submissions') async submission(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: {
      artifactRef: string;
      version: string;
      digest: string;
      priceMinor: number;
      currency: string;
      licenseCode: string;
      permissions?: Record<string, unknown>;
      support?: Record<string, unknown>;
      artifactType?: MarketplaceArtifactType;
      pluginMetadata?: MarketplaceArtifactMetadata;
    },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.packages.createSubmission({
      ...body,
      sellerTenantId: tenant.tenantId,
      actorId: tenant.userId,
      idempotencyKey: idempotencyKey ?? '',
    });
  }
  @Post('submissions/:id/confirm') async confirmSubmission(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.packages.confirmUpload(id, tenant.tenantId);
  }
  @Post('moderation/submissions/:id/approve') async approveSubmission(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    return this.packages.approve(id, tenant.tenantId);
  }
  @Post('moderation/submissions/:id/publication') async confirmPublication(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { commitSha: string },
  ) {
    await this.tenant(auth, tenantId, 'tenant:manage');
    return this.packages.confirmPublication(id, body.commitSha);
  }
  @Post('packages/:versionId/download-ticket') async downloadTicket(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('versionId') versionId: string,
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:read');
    return this.packages.createTicket(tenant.tenantId, versionId);
  }
  @Post('download-tickets/redeem') async redeemTicket(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { token: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:read');
    return this.packages.redeemTicket(tenant.tenantId, body.token);
  }
  @Post('download-tickets/:id/complete') async completeTicket(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:read');
    return this.packages.completeTicket(tenant.tenantId, id);
  }
  private tenant(auth: string | undefined, tenantId: string | undefined, permission: 'resources:read' | 'resources:write' | 'tenant:manage') {
    return this.context.require(auth, tenantId, permission);
  }

  @Post('seller') async seller(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { country: string; termsVersion?: string; acceptTerms?: boolean },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    return this.marketplace.upsertSeller({
      tenantId: tenant.tenantId,
      country: body.country,
      termsVersion: body.termsVersion,
      acceptTerms: body.acceptTerms,
    });
  }
  @Post('listings') async createListing(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: {
      artifactRef: string;
      version: string;
      digest: string;
      priceMinor: number;
      currency: string;
      licenseCode: string;
      permissions?: Record<string, unknown>;
      support?: Record<string, unknown>;
      artifactType?: MarketplaceArtifactType;
      pluginMetadata?: MarketplaceArtifactMetadata;
    },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.marketplace.createListing({
      ...body,
      sellerTenantId: tenant.tenantId,
    });
  }
  @Post('listings/:id/publish') async publish(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.marketplace.publishListing(id, tenant.tenantId);
  }
  @Post('orders') async order(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { listingVersionId: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.marketplace.createOrder({
      buyerTenantId: tenant.tenantId,
      listingVersionId: body.listingVersionId,
      idempotencyKey: idempotencyKey ?? '',
    });
  }
  @Post('orders/:id/checkout') async checkout(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { successUrl: string; cancelUrl: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.payments.checkout({
      orderId: id,
      buyerTenantId: tenant.tenantId,
      ...body,
    });
  }
  @Get('purchases') async purchases(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.tenant(auth, tenantId, 'resources:read');
    return this.marketplace.listPurchases(tenant.tenantId);
  }
  @Get('sales') async sales(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.tenant(auth, tenantId, 'resources:read');
    return this.marketplace.listSales(tenant.tenantId);
  }
  @Post('payouts') async payout(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { currency: string; amountMinor: number },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    return this.marketplace.createPayout({
      sellerTenantId: tenant.tenantId,
      currency: body.currency.toUpperCase(),
      amountMinor: body.amountMinor,
      idempotencyKey: idempotencyKey ?? '',
    });
  }
  @Post('listings/:id/reports') async report(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { reasonCode: string; details?: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:read');
    return this.marketplace.reportListing({
      listingVersionId: id,
      reporterTenantId: tenant.tenantId,
      ...body,
    });
  }
  @Post('moderation/:id/appeal') async appeal(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { details: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'resources:write');
    return this.marketplace.appealModeration(id, tenant.tenantId, body.details);
  }
  @Post('moderation/:id/decision') async decideModeration(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { decision: 'suspend' | 'dismiss'; reason: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    return this.marketplace.decideModeration({ caseId: id, tenantId: tenant.tenantId, ...body });
  }
  @Get('api-keys') async listKeys(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    return this.keys.list(tenant.tenantId);
  }
  @Post('api-keys') async createKey(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { name: string; scopes: ApiKeyScope[]; expiresAt?: string },
  ) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    if (!body.scopes.every((scope) => API_KEY_SCOPES.includes(scope))) throw new BadRequestException('Invalid API key scope');
    const result = await this.keys.create({
      tenantId: tenant.tenantId,
      name: body.name,
      scopes: body.scopes,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });
    return {
      id: result.key.id,
      name: result.key.name,
      prefix: result.key.prefix,
      scopes: result.key.scopes,
      expiresAt: result.key.expiresAt,
      createdAt: result.key.createdAt,
      token: result.token,
    };
  }
  @Delete('api-keys/:id') async revokeKey(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.tenant(auth, tenantId, 'tenant:manage');
    await this.keys.revoke(tenant.tenantId, id);
    return { success: true };
  }
}
