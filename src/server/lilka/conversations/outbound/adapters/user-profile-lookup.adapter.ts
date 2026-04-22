import { Inject, Injectable } from '@nestjs/common';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { UserProfileLookupContract } from '../../domain/contracts/user-profile-lookup.contract';
import type { UserProfileRef } from '../../domain/types/user-profile-ref.type';

@Injectable()
export class UserProfileLookupAdapter extends UserProfileLookupContract {
  constructor(
    @Inject(GetOrCreateUserProfileUseCase)
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
  ) {
    super();
  }

  async getOrCreate(): Promise<UserProfileRef> {
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    return { id: profile.id };
  }
}
