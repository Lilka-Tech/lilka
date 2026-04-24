import { Injectable } from '@nestjs/common';
import { BillingProfileContract } from '../contracts/billing-profile.contract';
import { BillingProviderContract } from '../contracts/billing-provider.contract';
import type { BillingPlan } from '../dtos/billing.dto';

@Injectable()
export class CreateCheckoutSessionUseCase {
  constructor(
    private readonly billingProfile: BillingProfileContract,
    private readonly billingProvider: BillingProviderContract,
  ) {}

  async execute(plan: BillingPlan): Promise<{ url: string }> {
    const profile = await this.billingProfile.getOrCreate();
    return this.billingProvider.createCheckoutSession({
      plan,
      customerId: profile.stripeCustomerId,
      email: profile.email,
      userProfileId: profile.id,
    });
  }
}
