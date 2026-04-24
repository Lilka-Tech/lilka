import { Injectable } from '@nestjs/common';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { BillingProviderContract } from '../contracts/billing-provider.contract';
import type { BillingPlan } from '../dtos/billing.dto';

@Injectable()
export class CreateCheckoutSessionUseCase {
  constructor(
    private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase,
    private readonly billingProvider: BillingProviderContract,
  ) {}

  async execute(plan: BillingPlan): Promise<{ url: string }> {
    const profile = await this.getOrCreateUserProfile.execute();
    return this.billingProvider.createCheckoutSession({
      plan,
      customerId: profile.stripeCustomerId,
      email: profile.email,
      userProfileId: profile.id,
    });
  }
}
