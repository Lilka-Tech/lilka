import type { BillingPlan } from '../dtos/billing.dto';

export type BillingProfile = {
  id: string;
  email: string | null;
  plan: BillingPlan | 'free';
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeSubscriptionStatus?: string | null;
  planCurrentPeriodEnd?: Date | null;
};

export abstract class BillingProfileContract {
  abstract getOrCreate(): Promise<BillingProfile>;
  abstract findByStripeCustomerId(stripeCustomerId: string): Promise<BillingProfile | null>;
  abstract findByStripeSubscriptionId(stripeSubscriptionId: string): Promise<BillingProfile | null>;
  abstract findById(userProfileId: string): Promise<BillingProfile | null>;
  abstract save(profile: BillingProfile): Promise<BillingProfile>;
}
