import { Injectable } from '@nestjs/common';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import type { LinkProfileInput } from '../types/link-profile-input.type';
import { GetOrCreateUserProfileUseCase } from '../use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '../use-cases/link-user-profile.use-case';
import { UnlinkUserProfileUseCase } from '../use-cases/unlink-user-profile.use-case';

/**
 * Facade that preserves the public surface of the original service.
 * All business logic lives in dedicated use-cases.
 */
@Injectable()
export class UserProfileService {
  constructor(
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly linkUserProfileUseCase: LinkUserProfileUseCase,
    private readonly unlinkUserProfileUseCase: UnlinkUserProfileUseCase,
  ) {}

  async getOrCreateProfile(): Promise<UserProfileEntity> {
    return this.getOrCreateUserProfileUseCase.execute();
  }

  async linkProfile(data: LinkProfileInput): Promise<UserProfileEntity> {
    return this.linkUserProfileUseCase.execute(data);
  }

  async unlinkProfile(): Promise<UserProfileEntity> {
    return this.unlinkUserProfileUseCase.execute();
  }
}
