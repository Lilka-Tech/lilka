import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import { UserProfileRepository } from '../repositories/user-profile.repository';

@Injectable()
export class GetOrCreateUserProfileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userProfileRepository: UserProfileRepository,
  ) {}

  async execute(): Promise<UserProfileEntity> {
    this.logger.info('Fetching or creating base user profile');
    let profile = await this.userProfileRepository.findFirst();
    if (!profile) {
      profile = this.userProfileRepository.createDraft({
        auth0Id: null,
        email: '',
        name: '',
        avatarUrl: '',
        isLinked: false,
      });
      profile = await this.userProfileRepository.save(profile);
    }
    this.logger.info('Completed fetching or creating user profile');
    return profile;
  }
}
