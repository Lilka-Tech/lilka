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
    // NOTE: Single-user local deployment — there is a theoretical race between
    // findOne and save, but in practice only one process writes here so we
    // accept the simple implementation over a transaction. If this ever runs
    // in a concurrent environment, wrap in a transaction or use INSERT OR IGNORE.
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
