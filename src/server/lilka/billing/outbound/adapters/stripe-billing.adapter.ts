import { Injectable } from '@nestjs/common';
import Stripe from 'stripe';
import type { UserPlan } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { BillingProviderContract } from '../../domain/contracts/billing-provider.contract';

@Injectable()
export class StripeBillingAdapter implements BillingProviderContract {
  private readonly stripe: Stripe;

  constructor(private readonly env: EnvAdapter) {
    this.stripe = new Stripe(this.env.stripeSecretKey);
  }

  async createCheckoutSession(input: {
    plan: Exclude<UserPlan, 'free'>;
    customerId?: string | null;
    email?: string | null;
    userProfileId: string;
  }): Promise<{ url: string }> {
    const price = this.priceForPlan(input.plan);
    const sessionPayload = Object.fromEntries([
      ['mode', 'subscription'],
      ['line_items', [{ price, quantity: 1 }]],
      ['success_url', this.env.billingSuccessUrl],
      ['cancel_url', this.env.billingCancelUrl],
      ['client_reference_id', input.userProfileId],
      ['customer', input.customerId ?? undefined],
      ['customer_email', input.customerId ? undefined : (input.email ?? undefined)],
      ['metadata', { userProfileId: input.userProfileId, plan: input.plan }],
      ['subscription_data', { metadata: { userProfileId: input.userProfileId, plan: input.plan } }],
    ]);
    const session = await this.stripe.checkout.sessions.create(sessionPayload);
    if (!session.url) throw new Error('Stripe did not return a checkout URL');
    return { url: session.url };
  }

  async cancelSubscription(subscriptionId: string): Promise<void> {
    // biome-ignore lint/style/useNamingConvention: Stripe SDK payload uses snake_case fields.
    await this.stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
  }

  constructWebhookEvent(payload: string | Buffer, signature: string): unknown {
    return this.stripe.webhooks.constructEvent(payload, signature, this.env.stripeWebhookSecret);
  }

  private priceForPlan(plan: Exclude<UserPlan, 'free'>): string {
    if (plan === 'pro') return this.env.get('STRIPE_PRICE_PRO');
    return this.env.get('STRIPE_PRICE_TEAM');
  }
}
