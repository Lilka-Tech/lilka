import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { isUniqueViolation } from '@/server/shared/helpers/unique-violation.helper';
import type { MarketplaceArtifactMetadata, MarketplaceArtifactType } from '../entities/marketplace.entities';
import {
  MarketplaceFeePolicyEntity,
  MarketplaceLedgerEntryEntity,
  MarketplaceListingVersionEntity,
  MarketplaceModerationCaseEntity,
  MarketplaceOrderEntity,
  MarketplacePaymentEntity,
  MarketplacePayoutEntity,
  MarketplacePurchaseEntitlementEntity,
  MarketplaceSellerAccountEntity,
} from '../entities/marketplace.entities';
import { MarketplaceEconomicsService } from './marketplace-economics.service';

@Injectable()
export class MarketplaceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly economics: MarketplaceEconomicsService,
  ) {}

  async browseListings(input: { artifactType?: MarketplaceArtifactType; query?: string; limit?: number }) {
    const limit = Math.max(1, Math.min(input.limit ?? 100, 200));
    const listings = await this.dataSource.getRepository(MarketplaceListingVersionEntity).find({
      where: input.artifactType ? { status: 'published', artifactType: input.artifactType } : { status: 'published' },
      order: { publishedAt: 'DESC', createdAt: 'DESC' },
      take: limit,
    });
    const query = input.query?.trim().toLowerCase();
    return listings.filter((item) => !query || `${item.artifactRef} ${item.version}`.toLowerCase().includes(query)).map((item) => this.publicListing(item));
  }

  async getListing(id: string) {
    const listing = await this.dataSource.getRepository(MarketplaceListingVersionEntity).findOneBy({ id });
    if (!listing || listing.status === 'draft') throw new NotFoundException('Listing not found');
    return this.publicListing(listing);
  }

  async listArtifactVersions(artifactType: MarketplaceArtifactType, artifactRef: string) {
    const rows = await this.dataSource.getRepository(MarketplaceListingVersionEntity).find({
      where: { artifactType, artifactRef },
      order: { createdAt: 'DESC' },
    });
    return rows.filter((row) => row.status !== 'draft').map((row) => this.publicListing(row));
  }

  async revocations() {
    const listings = await this.dataSource
      .getRepository(MarketplaceListingVersionEntity)
      .find({ where: { status: 'suspended' }, order: { createdAt: 'DESC' } });
    const cases = await this.dataSource.getRepository(MarketplaceModerationCaseEntity).find({ where: { status: 'actioned' }, order: { updatedAt: 'DESC' } });
    const reasonByListing = new Map(cases.map((item) => [item.listingVersionId, item.decision ?? item.reasonCode]));
    return listings.map((listing) => ({
      listingVersionId: listing.id,
      artifactRef: listing.artifactRef,
      version: listing.version,
      digest: listing.digest,
      reason: reasonByListing.get(listing.id) ?? 'security suspension',
    }));
  }

  async createListing(input: {
    artifactRef: string;
    version: string;
    sellerTenantId: string;
    digest: string;
    priceMinor: number;
    currency: string;
    licenseCode: string;
    permissions?: Record<string, unknown>;
    support?: Record<string, unknown>;
    objectKey?: string | null;
    artifactType?: MarketplaceArtifactType;
    pluginMetadata?: MarketplaceArtifactMetadata | Record<string, never>;
  }) {
    if (!input.artifactRef.trim() || !input.version.trim() || !/^[a-f0-9]{64}$/i.test(input.digest))
      throw new BadRequestException('Artifact ref, version and SHA-256 digest are required');
    if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor < 0) throw new BadRequestException('Price must use non-negative minor units');
    const currency = input.currency.toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Currency must be an ISO 4217 alpha-3 code');
    const repo = this.dataSource.getRepository(MarketplaceListingVersionEntity);
    if (
      await repo.findOneBy({
        artifactRef: input.artifactRef,
        version: input.version,
      })
    )
      throw new ConflictException('Listing version already exists and is immutable');
    try {
      return await repo.save(
        repo.create({
          ...input,
          objectKey: input.objectKey ?? null,
          artifactType: input.artifactType ?? input.pluginMetadata?.artifactType ?? 'plugin',
          currency,
          permissions: input.permissions ?? {},
          support: input.support ?? {},
          pluginMetadata: input.pluginMetadata ?? {},
          status: 'draft',
          publishedAt: null,
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Listing version already exists and is immutable');
      throw error;
    }
  }

  private publicListing(listing: MarketplaceListingVersionEntity) {
    return {
      id: listing.id,
      artifactRef: listing.artifactRef,
      artifactType: listing.artifactType,
      version: listing.version,
      digest: listing.digest,
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      licenseCode: listing.licenseCode,
      permissions: listing.permissions,
      support: listing.support,
      metadata: listing.pluginMetadata,
      status: listing.status,
      publishedAt: listing.publishedAt,
    };
  }

  async upsertSeller(input: {
    tenantId: string;
    country: string;
    providerAccountId?: string | null;
    onboardingStatus?: 'pending' | 'enabled' | 'restricted' | 'disabled';
    capabilities?: string[];
    termsVersion?: string | null;
    acceptTerms?: boolean;
  }) {
    const repo = this.dataSource.getRepository(MarketplaceSellerAccountEntity);
    const current = await repo.findOneBy({ tenantId: input.tenantId });
    const country = input.country.toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) throw new BadRequestException('Seller country must be ISO alpha-2');
    return repo.save(
      repo.create({
        ...current,
        tenantId: input.tenantId,
        country,
        providerAccountId: input.providerAccountId ?? current?.providerAccountId ?? null,
        onboardingStatus: input.onboardingStatus ?? current?.onboardingStatus ?? 'pending',
        capabilities: input.capabilities ?? current?.capabilities ?? [],
        termsVersion: input.termsVersion ?? current?.termsVersion ?? null,
        termsAcceptedAt: input.acceptTerms ? new Date() : (current?.termsAcceptedAt ?? null),
      }),
    );
  }

  listPurchases(buyerTenantId: string) {
    return this.dataSource.getRepository(MarketplaceOrderEntity).find({ where: { buyerTenantId }, order: { createdAt: 'DESC' } });
  }
  listSales(sellerTenantId: string) {
    return this.dataSource.getRepository(MarketplaceOrderEntity).find({ where: { sellerTenantId }, order: { createdAt: 'DESC' } });
  }

  async publishListing(id: string, sellerTenantId: string) {
    return this.dataSource.transaction(async (manager) => {
      const listing = await manager.findOne(MarketplaceListingVersionEntity, {
        where: { id, sellerTenantId },
      });
      if (!listing) throw new NotFoundException('Listing version not found');
      if (listing.status !== 'draft') throw new ConflictException('Published listing versions are immutable');
      if (listing.priceMinor > 0) {
        const seller = await manager.findOne(MarketplaceSellerAccountEntity, {
          where: { tenantId: sellerTenantId },
        });
        if (!seller || seller.onboardingStatus !== 'enabled' || !seller.termsAcceptedAt)
          throw new ForbiddenException('Seller onboarding and marketplace terms are required');
      }
      listing.status = 'published';
      listing.publishedAt = new Date();
      return manager.save(listing);
    });
  }

  async createOrder(input: { buyerTenantId: string; listingVersionId: string; idempotencyKey: string }) {
    return this.dataSource.transaction(async (manager) => {
      const existing = await manager.findOne(MarketplaceOrderEntity, {
        where: {
          buyerTenantId: input.buyerTenantId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      if (existing) return existing;
      const listing = await manager.findOne(MarketplaceListingVersionEntity, {
        where: { id: input.listingVersionId, status: 'published' },
      });
      if (!listing) throw new NotFoundException('Published listing version not found');
      if (listing.sellerTenantId === input.buyerTenantId) throw new BadRequestException('A tenant cannot buy its own listing');
      const policy = await manager.findOne(MarketplaceFeePolicyEntity, {
        where: { active: true },
        order: { effectiveAt: 'DESC' },
      });
      if (!policy) throw new ConflictException('No active marketplace fee policy');
      const amounts = this.economics.calculate(listing.priceMinor, policy);
      return manager.save(
        MarketplaceOrderEntity,
        manager.create(MarketplaceOrderEntity, {
          ...input,
          sellerTenantId: listing.sellerTenantId,
          status: 'pending',
          ...amounts,
          currency: listing.currency,
          commercialSnapshot: {
            artifactRef: listing.artifactRef,
            version: listing.version,
            digest: listing.digest,
            licenseCode: listing.licenseCode,
            permissions: listing.permissions,
            feePolicy: {
              code: policy.code,
              version: policy.version,
              basisPoints: policy.basisPoints,
              minimumMinor: policy.minimumMinor,
            },
          },
        }),
      );
    });
  }

  async confirmPayment(input: { orderId: string; providerPaymentId: string; processorFeeMinor?: number; providerCreatedAt: Date }) {
    return this.dataSource.transaction(async (manager) => {
      const duplicate = await manager.findOne(MarketplacePaymentEntity, {
        where: { providerPaymentId: input.providerPaymentId },
      });
      if (duplicate) return { payment: duplicate, duplicate: true };
      const order = await manager.findOne(MarketplaceOrderEntity, {
        where: { id: input.orderId },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status !== 'pending') throw new ConflictException(`Order cannot be paid from ${order.status}`);
      const payment = await manager.save(
        MarketplacePaymentEntity,
        manager.create(MarketplacePaymentEntity, {
          ...input,
          processorFeeMinor: input.processorFeeMinor ?? 0,
          status: 'succeeded',
        }),
      );
      order.status = 'paid';
      await manager.save(order);
      await this.postSaleLedger(manager, order, payment.id, payment.processorFeeMinor);
      const entitlement = await manager.save(
        MarketplacePurchaseEntitlementEntity,
        manager.create(MarketplacePurchaseEntitlementEntity, {
          buyerTenantId: order.buyerTenantId,
          listingVersionId: order.listingVersionId,
          orderId: order.id,
          paymentId: payment.id,
          status: 'active',
        }),
      );
      return { payment, entitlement, duplicate: false };
    });
  }

  async reversePayment(providerPaymentId: string, kind: 'refund' | 'dispute') {
    return this.dataSource.transaction(async (manager) => {
      const payment = await manager.findOne(MarketplacePaymentEntity, {
        where: { providerPaymentId },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.status !== 'succeeded') return { payment, duplicate: true };
      const order = await manager.findOneByOrFail(MarketplaceOrderEntity, {
        id: payment.orderId,
      });
      payment.status = kind === 'refund' ? 'refunded' : 'disputed';
      order.status = payment.status;
      await manager.save(payment);
      await manager.save(order);
      const entitlement = await manager.findOneByOrFail(MarketplacePurchaseEntitlementEntity, { orderId: order.id });
      entitlement.status = kind === 'refund' ? 'revoked' : 'suspended';
      entitlement.reason = kind;
      entitlement.revokedAt = new Date();
      await manager.save(entitlement);
      await this.postCompensation(manager, order, payment.id, kind);
      return { payment, entitlement, duplicate: false };
    });
  }

  async requirePackageAccess(tenantId: string, listingVersionId: string, manager?: EntityManager) {
    const listing = await (manager ?? this.dataSource).getRepository(MarketplaceListingVersionEntity).findOneBy({ id: listingVersionId });
    if (!listing || listing.status !== 'published') throw new ForbiddenException('Package is unavailable');
    if (listing.priceMinor === 0 || listing.sellerTenantId === tenantId) return listing;
    const entitlement = await (manager ?? this.dataSource).getRepository(MarketplacePurchaseEntitlementEntity).findOneBy({
      buyerTenantId: tenantId,
      listingVersionId,
      status: 'active',
    });
    if (!entitlement) throw new ForbiddenException('An active package entitlement is required');
    return listing;
  }

  async requireArtifactAccess(tenantId: string, artifact: { ref: string; version: string | null; digest?: string | null }) {
    const repo = this.dataSource.getRepository(MarketplaceListingVersionEntity);
    const listing = artifact.digest
      ? await repo.findOne({
          where: [{ digest: artifact.digest }, { artifactRef: artifact.ref, version: artifact.version ?? '' }],
          order: { createdAt: 'DESC' },
        })
      : await repo.findOne({
          where: { artifactRef: artifact.ref, version: artifact.version ?? '' },
          order: { createdAt: 'DESC' },
        });
    if (!listing) return false;
    await this.requirePackageAccess(tenantId, listing.id);
    return true;
  }

  async createPayout(input: { sellerTenantId: string; currency: string; amountMinor: number; idempotencyKey: string }) {
    return this.dataSource.transaction(async (manager) => {
      const existing = await manager.findOne(MarketplacePayoutEntity, {
        where: {
          sellerTenantId: input.sellerTenantId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      if (existing) return existing;
      const orders = await manager.find(MarketplaceOrderEntity, {
        where: {
          sellerTenantId: input.sellerTenantId,
          currency: input.currency,
        },
      });
      const orderIds = new Set(orders.map((order) => order.id));
      const ledger = await manager.find(MarketplaceLedgerEntryEntity, {
        where: { currency: input.currency, account: 'seller_payable' },
      });
      const available = ledger
        .filter((entry) => orderIds.has(entry.orderId))
        .reduce((sum, entry) => sum + (entry.direction === 'credit' ? entry.amountMinor : -entry.amountMinor), 0);
      if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > available)
        throw new ConflictException('Insufficient available seller balance');
      const payout = await manager.save(
        MarketplacePayoutEntity,
        manager.create(MarketplacePayoutEntity, {
          ...input,
          status: 'pending',
          providerPayoutId: null,
          failureCode: null,
        }),
      );
      const orderId = orders[0]?.id ?? payout.id;
      await manager.save(MarketplaceLedgerEntryEntity, [
        manager.create(MarketplaceLedgerEntryEntity, {
          transactionId: payout.id,
          orderId,
          account: 'seller_payable',
          direction: 'debit',
          amountMinor: input.amountMinor,
          currency: input.currency,
          kind: 'payout',
        }),
        manager.create(MarketplaceLedgerEntryEntity, {
          transactionId: payout.id,
          orderId,
          account: 'payout_clearing',
          direction: 'credit',
          amountMinor: input.amountMinor,
          currency: input.currency,
          kind: 'payout',
        }),
      ]);
      return payout;
    });
  }

  async settlePayout(
    id: string,
    input: {
      status: 'paid' | 'failed';
      providerPayoutId?: string;
      failureCode?: string;
    },
  ) {
    return this.dataSource.transaction(async (manager) => {
      const payout = await manager.findOneByOrFail(MarketplacePayoutEntity, {
        id,
      });
      if (payout.status !== 'pending') return { payout, duplicate: true };
      if (input.status === 'paid' && !input.providerPayoutId) throw new BadRequestException('Paid payout requires provider reference');
      payout.status = input.status;
      payout.providerPayoutId = input.providerPayoutId ?? null;
      payout.failureCode = input.failureCode ?? null;
      await manager.save(payout);
      if (input.status === 'failed') {
        const reservation = await manager.findOneOrFail(MarketplaceLedgerEntryEntity, {
          where: {
            transactionId: payout.id,
            account: 'seller_payable',
            direction: 'debit',
          },
        });
        const transactionId = `${payout.id}:failed`;
        await manager.save(MarketplaceLedgerEntryEntity, [
          manager.create(MarketplaceLedgerEntryEntity, {
            transactionId,
            orderId: reservation.orderId,
            account: 'payout_clearing',
            direction: 'debit',
            amountMinor: payout.amountMinor,
            currency: payout.currency,
            kind: 'payout',
          }),
          manager.create(MarketplaceLedgerEntryEntity, {
            transactionId,
            orderId: reservation.orderId,
            account: 'seller_payable',
            direction: 'credit',
            amountMinor: payout.amountMinor,
            currency: payout.currency,
            kind: 'payout',
          }),
        ]);
      }
      return { payout, duplicate: false };
    });
  }

  async resolveDispute(providerPaymentId: string, outcome: 'won' | 'lost') {
    return this.dataSource.transaction(async (manager) => {
      const payment = await manager.findOne(MarketplacePaymentEntity, {
        where: { providerPaymentId },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.status !== 'disputed') return { payment, duplicate: true };
      if (outcome === 'lost') return { payment, duplicate: true };
      const order = await manager.findOneByOrFail(MarketplaceOrderEntity, {
        id: payment.orderId,
      });
      payment.status = 'succeeded';
      order.status = 'paid';
      await manager.save(payment);
      await manager.save(order);
      const entitlement = await manager.findOneByOrFail(MarketplacePurchaseEntitlementEntity, { orderId: order.id });
      entitlement.status = 'active';
      entitlement.reason = null;
      entitlement.revokedAt = null;
      await manager.save(entitlement);
      const transactionId = `dispute-won:${payment.id}`;
      const original = await manager.find(MarketplaceLedgerEntryEntity, {
        where: { transactionId: `dispute:${payment.id}` },
      });
      await manager.save(
        MarketplaceLedgerEntryEntity,
        original.map((entry) =>
          manager.create(MarketplaceLedgerEntryEntity, {
            transactionId,
            orderId: entry.orderId,
            account: entry.account,
            direction: entry.direction === 'debit' ? 'credit' : 'debit',
            amountMinor: entry.amountMinor,
            currency: entry.currency,
            kind: 'dispute',
          }),
        ),
      );
      return { payment, entitlement, duplicate: false };
    });
  }

  reportListing(input: { listingVersionId: string; reporterTenantId: string | null; reasonCode: string; details?: string }) {
    const repo = this.dataSource.getRepository(MarketplaceModerationCaseEntity);
    return repo.save(
      repo.create({
        ...input,
        details: input.details ?? null,
        status: 'open',
        decision: null,
      }),
    );
  }

  async decideModeration(input: { caseId: string; decision: 'suspend' | 'dismiss'; reason: string; tenantId: string }) {
    return this.dataSource.transaction(async (manager) => {
      const moderation = await manager.findOneByOrFail(MarketplaceModerationCaseEntity, { id: input.caseId });
      const listing = await manager.findOneByOrFail(MarketplaceListingVersionEntity, { id: moderation.listingVersionId });
      if (listing.sellerTenantId !== input.tenantId) throw new ForbiddenException('Moderation case belongs to another tenant');
      if (moderation.status === 'actioned' || moderation.status === 'dismissed') return moderation;
      moderation.status = input.decision === 'suspend' ? 'actioned' : 'dismissed';
      moderation.decision = `${input.decision}:${input.reason}`;
      if (input.decision === 'suspend') {
        listing.status = 'suspended';
        await manager.save(listing);
      }
      return manager.save(moderation);
    });
  }

  async appealModeration(caseId: string, sellerTenantId: string, details: string) {
    const repo = this.dataSource.getRepository(MarketplaceModerationCaseEntity);
    const moderation = await repo.findOneByOrFail({ id: caseId });
    const listing = await this.dataSource.getRepository(MarketplaceListingVersionEntity).findOneByOrFail({ id: moderation.listingVersionId, sellerTenantId });
    if (listing.status !== 'suspended') throw new ConflictException('Only suspended listings can be appealed');
    moderation.status = 'appealed';
    moderation.details = `${moderation.details ?? ''}\nAppeal: ${details}`.trim();
    return repo.save(moderation);
  }

  async resolveAppeal(caseId: string, reinstate: boolean, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const moderation = await manager.findOneByOrFail(MarketplaceModerationCaseEntity, { id: caseId });
      if (moderation.status !== 'appealed') throw new ConflictException('Moderation case is not under appeal');
      moderation.status = reinstate ? 'dismissed' : 'actioned';
      moderation.decision = `${reinstate ? 'reinstated' : 'appeal_denied'}:${reason}`;
      if (reinstate) {
        const listing = await manager.findOneByOrFail(MarketplaceListingVersionEntity, { id: moderation.listingVersionId });
        listing.status = 'published';
        await manager.save(listing);
      }
      return manager.save(moderation);
    });
  }

  async suspendListing(listingVersionId: string, reason: string, actorTenantId: string | null = null) {
    return this.dataSource.transaction(async (manager) => {
      const listing = await manager.findOneByOrFail(MarketplaceListingVersionEntity, { id: listingVersionId });
      listing.status = 'suspended';
      await manager.save(listing);
      return manager.save(
        MarketplaceModerationCaseEntity,
        manager.create(MarketplaceModerationCaseEntity, {
          listingVersionId,
          reporterTenantId: actorTenantId,
          reasonCode: reason,
          status: 'actioned',
          decision: 'listing_suspended',
        }),
      );
    });
  }

  private async postSaleLedger(manager: EntityManager, order: MarketplaceOrderEntity, transactionId: string, processorFeeMinor: number) {
    const entries = [
      {
        account: 'processor_receivable',
        direction: 'debit' as const,
        amountMinor: order.grossMinor,
      },
      {
        account: 'seller_payable',
        direction: 'credit' as const,
        amountMinor: order.sellerPayableMinor,
      },
      {
        account: 'platform_revenue',
        direction: 'credit' as const,
        amountMinor: order.platformFeeMinor,
      },
    ];
    if (processorFeeMinor > 0)
      entries.push(
        {
          account: 'processor_expense',
          direction: 'debit',
          amountMinor: processorFeeMinor,
        },
        {
          account: 'processor_receivable',
          direction: 'credit',
          amountMinor: processorFeeMinor,
        },
      );
    if (!this.economics.balanced(entries)) throw new ConflictException('Marketplace ledger is not balanced');
    await manager.save(
      MarketplaceLedgerEntryEntity,
      entries.map((entry) =>
        manager.create(MarketplaceLedgerEntryEntity, {
          ...entry,
          transactionId,
          orderId: order.id,
          currency: order.currency,
          kind: 'sale',
        }),
      ),
    );
  }

  private async postCompensation(manager: EntityManager, order: MarketplaceOrderEntity, paymentId: string, kind: 'refund' | 'dispute') {
    const transactionId = `${kind}:${paymentId}`;
    const existing = await manager.findOne(MarketplaceLedgerEntryEntity, {
      where: { transactionId },
    });
    if (existing) return;
    await manager.save(MarketplaceLedgerEntryEntity, [
      manager.create(MarketplaceLedgerEntryEntity, {
        transactionId,
        orderId: order.id,
        account: 'seller_payable',
        direction: 'debit',
        amountMinor: order.sellerPayableMinor,
        currency: order.currency,
        kind,
      }),
      manager.create(MarketplaceLedgerEntryEntity, {
        transactionId,
        orderId: order.id,
        account: 'platform_revenue',
        direction: 'debit',
        amountMinor: order.platformFeeMinor,
        currency: order.currency,
        kind,
      }),
      manager.create(MarketplaceLedgerEntryEntity, {
        transactionId,
        orderId: order.id,
        account: 'processor_receivable',
        direction: 'credit',
        amountMinor: order.grossMinor,
        currency: order.currency,
        kind,
      }),
    ]);
  }
}
