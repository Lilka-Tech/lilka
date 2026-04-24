import { Injectable } from '@nestjs/common';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { CoworkUserProfileContract } from '../../domain/contracts/cowork-user-profile.contract';

@Injectable()
export class CoworkUserProfileAdapter implements CoworkUserProfileContract {
  constructor(private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase) {}

  async getCurrentUserProfileId(): Promise<string> {
    return (await this.getOrCreateUserProfile.execute()).id;
  }
}
