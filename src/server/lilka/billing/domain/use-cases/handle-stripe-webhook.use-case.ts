import { Injectable } from '@nestjs/common';
import type { UserPlan } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { UserProfileRepository } from '@/server/lilka/user-profile/domain/repositories/user-profile.repository';
import { BillingProviderContract } from '../contracts/billing-provider.contract';

type StripeLikeEvent = {
  type?: string;
  data?: { object?: Record<string, unknown> };
};

@Injectable()
export class HandleStripeWebhookUseCase {
  constructor(
    private readonly billingProvider: BillingProviderContract,
    private readonly userProfileRepository: UserProfileRepository,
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
    const profile = await this.userProfileRepository.findFirst();
    if (!profile || profile.id !== userProfileId) return;
    profile.stripeCustomerId = this.stringFrom(session.customer) ?? profile.stripeCustomerId;
    profile.stripeSubscriptionId = this.stringFrom(session.subscription) ?? profile.stripeSubscriptionId;
    await this.userProfileRepository.save(profile);
  }

  private async handleSubscription(subscription: Record<string, unknown>): Promise<void> {
    const subscriptionId = this.stringFrom(subscription.id);
    const customerId = this.stringFrom(subscription.customer);
    const profile = subscriptionId
      ? await this.userProfileRepository.findByStripeSubscriptionId(subscriptionId)
      : customerId
        ? await this.userProfileRepository.findByStripeCustomerId(customerId)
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
    await this.userProfileRepository.save(profile);
  }

  private planForStatus(status: string, paidPlan: UserPlan, periodEnd?: Date | null): UserPlan {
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
