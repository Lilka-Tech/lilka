import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentTenantContract } from '../../../tenancy/domain/contracts/current-tenant.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { EntitlementPolicy } from '../../domain/services/entitlement.policy';
import { QuotaStatusService } from '../../domain/services/quota-status.service';
import { StripeEventService } from '../../domain/services/stripe-event.service';
import { SubscriptionService } from '../../domain/services/subscription.service';
import { UsageLedgerService } from '../../domain/services/usage-ledger.service';
import {
  CheckoutInputSchema,
  EntitlementOutputSchema,
  PortalInputSchema,
  QuotaStatusOutputSchema,
  ReplayBillingEventInputSchema,
  StripeWebhookInputSchema,
  StripeWebhookOutputSchema,
  SuccessOutputSchema,
  UrlOutputSchema,
  UsageInputSchema,
  UsageOutputSchema,
} from '../dtos/billing.dto';
@Router({ alias: 'billing' })
export class BillingRouter {
  constructor(
    private currentTenant: CurrentTenantContract,
    private subscriptions: SubscriptionService,
    private entitlementPolicy: EntitlementPolicy,
    private ledger: UsageLedgerService,
    private stripeEvents: StripeEventService,
    private quotaStatus: QuotaStatusService,
  ) {}
  @Mutation({ input: CheckoutInputSchema, output: UrlOutputSchema }) async checkout(
    @Ctx() ctx: MarketplaceContextData,
    @Input() input: { successUrl: string; cancelUrl: string },
  ) {
    const tenant = await this.currentTenant.require(ctx, 'billing:manage');
    return this.subscriptions.checkout({ tenantId: tenant.tenantId, email: ctx.email, ...input });
  }
  @Mutation({ input: PortalInputSchema, output: UrlOutputSchema }) async portal(@Ctx() ctx: MarketplaceContextData, @Input() input: { returnUrl: string }) {
    const tenant = await this.currentTenant.require(ctx, 'billing:manage');
    return this.subscriptions.portal(tenant.tenantId, input.returnUrl);
  }
  @Query({ output: EntitlementOutputSchema }) async entitlements(@Ctx() ctx: MarketplaceContextData) {
    const tenant = await this.currentTenant.require(ctx);
    return this.entitlementPolicy.effective(tenant.tenantId);
  }
  @Query({ input: UsageInputSchema, output: UsageOutputSchema }) async usage(@Ctx() ctx: MarketplaceContextData, @Input() input: { from: Date; to: Date }) {
    const tenant = await this.currentTenant.require(ctx, 'billing:manage');
    return this.ledger.aggregate(tenant.tenantId, input.from, input.to);
  }
  @Query({ output: QuotaStatusOutputSchema }) async currentQuotaStatus(@Ctx() ctx: MarketplaceContextData) {
    const tenant = await this.currentTenant.require(ctx);
    return this.quotaStatus.current(tenant.tenantId);
  }
  @Mutation({ input: StripeWebhookInputSchema, output: StripeWebhookOutputSchema }) stripeWebhook(@Input() input: { rawBody: string; signature: string }) {
    return this.stripeEvents.receive(input.rawBody, input.signature);
  }
  @Mutation({ input: ReplayBillingEventInputSchema, output: SuccessOutputSchema }) async replayStripeEvent(
    @Ctx() ctx: MarketplaceContextData,
    @Input() input: { providerEventId: string },
  ) {
    const tenant = await this.currentTenant.require(ctx, 'billing:manage');
    return this.stripeEvents.replay(tenant.tenantId, input.providerEventId);
  }
}
