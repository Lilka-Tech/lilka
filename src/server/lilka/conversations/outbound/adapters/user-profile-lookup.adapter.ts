import { Injectable } from '@nestjs/common';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { UserProfileLookupContract } from '../../domain/contracts/user-profile-lookup.contract';
import type { UserProfileRef } from '../../domain/dtos/conversation.dto';

@Injectable()
export class UserProfileLookupAdapter implements UserProfileLookupContract {
  constructor(private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase) {}

  async getOrCreate(): Promise<UserProfileRef> {
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    return { id: profile.id };
  }
}
