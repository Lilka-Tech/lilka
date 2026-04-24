import { Injectable } from '@nestjs/common';
import { BillingProfileContract } from '../contracts/billing-profile.contract';
import { BillingProviderContract } from '../contracts/billing-provider.contract';
import type { BillingPlan } from '../dtos/billing.dto';

type PaidOrFreePlan = BillingPlan | 'free';

type StripeLikeEvent = {
  type?: string;
  data?: { object?: Record<string, unknown> };
};

@Injectable()
export class HandleStripeWebhookUseCase {
  constructor(
    private readonly billingProvider: BillingProviderContract,
    private readonly billingProfile: BillingProfileContract,
  ) {}

  async execute(payload: string | Buffer, signature: string): Promise<{ received: true }> {
    const event = this.billingProvider.constructWebhookEvent(payload, signature) as StripeLikeEvent;
    const object = event.data?.object ?? {};
    if (event.type === 'checkout.session.completed') await this.handleCheckoutSession(object);
    if (event.type?.startsWith('customer.subscription.')) await this.handleSubscription(object);
    return { received: true };
  }

  private async handleCheckoutSession(session: Record<string, unknown>): Promise<void> {
    const userProfileId = this.stringFrom(session.client_reference_id) ?? this.metadata(session).userProfileId;
    if (!userProfileId) return;
    const profile = await this.billingProfile.findById(userProfileId);
    if (!profile) return;
    profile.stripeCustomerId = this.stringFrom(session.customer) ?? profile.stripeCustomerId;
    profile.stripeSubscriptionId = this.stringFrom(session.subscription) ?? profile.stripeSubscriptionId;
    await this.billingProfile.save(profile);
  }

  private async handleSubscription(subscription: Record<string, unknown>): Promise<void> {
    const subscriptionId = this.stringFrom(subscription.id);
    const customerId = this.stringFrom(subscription.customer);
    const profile = subscriptionId
      ? await this.billingProfile.findByStripeSubscriptionId(subscriptionId)
      : customerId
        ? await this.billingProfile.findByStripeCustomerId(customerId)
        : null;
    if (!profile) return;

    const metadata = this.metadata(subscription);
    const plan = metadata.plan === 'team' ? 'team' : metadata.plan === 'pro' ? 'pro' : profile.plan;
    const status = this.stringFrom(subscription.status) ?? 'unknown';
    const periodEnd = this.secondsToDate(subscription.current_period_end);
    profile.stripeCustomerId = customerId ?? profile.stripeCustomerId;
    profile.stripeSubscriptionId = subscriptionId ?? profile.stripeSubscriptionId;
    profile.stripeSubscriptionStatus = status;
    profile.planCurrentPeriodEnd = periodEnd ?? profile.planCurrentPeriodEnd;
    profile.plan = this.planForStatus(status, plan, periodEnd);
    await this.billingProfile.save(profile);
  }

  private planForStatus(status: string, paidPlan: PaidOrFreePlan, periodEnd?: Date | null): PaidOrFreePlan {
    if (['active', 'trialing', 'past_due'].includes(status)) return paidPlan;
    if (status === 'canceled' || status === 'unpaid') {
      if (periodEnd && periodEnd.getTime() > Date.now()) return paidPlan;
      return 'free';
    }
    return paidPlan;
  }

  private metadata(object: Record<string, unknown>): Record<string, string> {
    return typeof object.metadata === 'object' && object.metadata ? (object.metadata as Record<string, string>) : {};
  }

  private stringFrom(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
  }

  private secondsToDate(value: unknown): Date | null {
    return typeof value === 'number' ? new Date(value * 1000) : null;
  }
}
