import { BadRequestException, Injectable } from '@nestjs/common';
import { BillingProfileContract } from '../contracts/billing-profile.contract';
import { BillingProviderContract } from '../contracts/billing-provider.contract';

@Injectable()
export class CancelSubscriptionUseCase {
  constructor(
    private readonly billingProfile: BillingProfileContract,
    private readonly billingProvider: BillingProviderContract,
  ) {}

  async execute(): Promise<{ success: boolean }> {
    const profile = await this.billingProfile.getOrCreate();
    if (!profile.stripeSubscriptionId) throw new BadRequestException('No active Stripe subscription');
    await this.billingProvider.cancelSubscription(profile.stripeSubscriptionId);
    profile.stripeSubscriptionStatus = 'cancel_at_period_end';
    await this.billingProfile.save(profile);
    return { success: true };
  }
}
