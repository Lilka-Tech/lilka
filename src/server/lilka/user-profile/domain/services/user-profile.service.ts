import { Injectable, Logger } from '@nestjs/common';
import { UserProfileEntity } from '../entities/user-profile.entity';
import { UserProfileRepository } from '../repositories/user-profile.repository';
import type { LinkProfileInput } from '../types/link-profile-input.type';

@Injectable()
export class UserProfileService {
  private readonly logger = new Logger(UserProfileService.name);

  constructor(private readonly userProfileRepository: UserProfileRepository) {}

  async getOrCreateProfile(): Promise<UserProfileEntity> {
    this.logger.log('Fetching or creating base user profile');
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
    return profile;
  }

  async linkProfile(data: LinkProfileInput): Promise<UserProfileEntity> {
    this.logger.log(`Linking profile: ${data.email}`);
    const profile = await this.getOrCreateProfile();
    profile.auth0Id = data.auth0Id;
    profile.email = data.email;
    profile.name = data.name;
    profile.avatarUrl = data.avatarUrl;
    profile.isLinked = true;
    return this.userProfileRepository.save(profile);
  }

  async unlinkProfile(): Promise<UserProfileEntity> {
    this.logger.log('Unlinking profile');
    const profile = await this.getOrCreateProfile();
    profile.auth0Id = null;
    profile.email = null;
    profile.name = null;
    profile.avatarUrl = null;
    profile.isLinked = false;
    return this.userProfileRepository.save(profile);
  }
}
