import { Injectable } from '@nestjs/common';
import { UserProfileRepository } from '@/server/lilka/user-profile/domain/repositories/user-profile.repository';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { type BillingProfile, BillingProfileContract } from '../../domain/contracts/billing-profile.contract';

@Injectable()
export class BillingProfileAdapter implements BillingProfileContract {
  constructor(
    private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase,
    private readonly userProfileRepository: UserProfileRepository,
  ) {}

  async getOrCreate(): Promise<BillingProfile> {
    return this.getOrCreateUserProfile.execute();
  }

  async findByStripeCustomerId(stripeCustomerId: string): Promise<BillingProfile | null> {
    return this.userProfileRepository.findByStripeCustomerId(stripeCustomerId);
  }

  async findByStripeSubscriptionId(stripeSubscriptionId: string): Promise<BillingProfile | null> {
    return this.userProfileRepository.findByStripeSubscriptionId(stripeSubscriptionId);
  }

  async findById(userProfileId: string): Promise<BillingProfile | null> {
    return this.userProfileRepository.findById(userProfileId);
  }

  async save(profile: BillingProfile): Promise<BillingProfile> {
    const entity = await this.userProfileRepository.findById(profile.id);
    if (!entity) return profile;
    Object.assign(entity, profile);
    return this.userProfileRepository.save(entity);
  }
}
