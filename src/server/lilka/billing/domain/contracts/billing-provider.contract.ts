import type { UserPlan } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';

export abstract class BillingProviderContract {
  abstract createCheckoutSession(input: {
    plan: Exclude<UserPlan, 'free'>;
    customerId?: string | null;
    email?: string | null;
    userProfileId: string;
  }): Promise<{ url: string }>;
  abstract cancelSubscription(subscriptionId: string): Promise<void>;
  abstract constructWebhookEvent(payload: string | Buffer, signature: string): unknown;
}
