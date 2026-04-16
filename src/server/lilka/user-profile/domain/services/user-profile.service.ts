import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import type { LinkProfileInput } from '../types/link-profile-input.type';
import { GetOrCreateUserProfileUseCase } from '../use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '../use-cases/link-user-profile.use-case';
import { UnlinkUserProfileUseCase } from '../use-cases/unlink-user-profile.use-case';

@Injectable()
export class UserProfileService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
    private readonly linkUserProfileUseCase: LinkUserProfileUseCase,
    private readonly unlinkUserProfileUseCase: UnlinkUserProfileUseCase,
  ) {}

  async getOrCreateProfile(): Promise<UserProfileEntity> {
    this.logger.info(`input=`);
    return this.getOrCreateUserProfileUseCase.execute();
  }

  async linkProfile(data: LinkProfileInput): Promise<UserProfileEntity> {
    this.logger.info(`input=auth0Id="${data.auth0Id}", email="${data.email}"`);
    return this.linkUserProfileUseCase.execute(data);
  }

  async unlinkProfile(): Promise<UserProfileEntity> {
    this.logger.info(`input=`);
    return this.unlinkUserProfileUseCase.execute();
  }
}
