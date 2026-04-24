import type { BillingPlan } from '../dtos/billing.dto';

export abstract class BillingProviderContract {
  abstract createCheckoutSession(input: {
    plan: BillingPlan;
    customerId?: string | null;
    email?: string | null;
    userProfileId: string;
  }): Promise<{ url: string }>;
  abstract cancelSubscription(subscriptionId: string): Promise<void>;
  abstract constructWebhookEvent(payload: string | Buffer, signature: string): unknown;
}
