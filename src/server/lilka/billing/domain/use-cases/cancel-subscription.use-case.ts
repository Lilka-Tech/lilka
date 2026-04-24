import { BadRequestException, Injectable } from '@nestjs/common';
import { UserProfileRepository } from '@/server/lilka/user-profile/domain/repositories/user-profile.repository';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { BillingProviderContract } from '../contracts/billing-provider.contract';

@Injectable()
export class CancelSubscriptionUseCase {
  constructor(
    private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase,
    private readonly userProfileRepository: UserProfileRepository,
    private readonly billingProvider: BillingProviderContract,
  ) {}

  async execute(): Promise<{ success: boolean }> {
    const profile = await this.getOrCreateUserProfile.execute();
    if (!profile.stripeSubscriptionId) throw new BadRequestException('No active Stripe subscription');
    await this.billingProvider.cancelSubscription(profile.stripeSubscriptionId);
    profile.stripeSubscriptionStatus = 'cancel_at_period_end';
    await this.userProfileRepository.save(profile);
    return { success: true };
  }
}
