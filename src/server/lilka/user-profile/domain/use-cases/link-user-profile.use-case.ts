import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import { UserProfileRepository } from '../repositories/user-profile.repository';
import type { LinkProfileInput } from '../types/link-profile-input.type';
import { GetOrCreateUserProfileUseCase } from './get-or-create-user-profile.use-case';

@Injectable()
export class LinkUserProfileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userProfileRepository: UserProfileRepository,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
  ) {}

  async execute(data: LinkProfileInput): Promise<UserProfileEntity> {
    this.logger.info(`Linking profile: ${data.email}`);
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    profile.auth0Id = data.auth0Id;
    profile.email = data.email;
    profile.name = data.name;
    profile.avatarUrl = data.avatarUrl;
    profile.isLinked = true;
    const saved = await this.userProfileRepository.save(profile);
    this.logger.info(`Completed linking profile: ${data.email}`);
    return saved;
  }
}
