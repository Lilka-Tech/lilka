import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import { UserProfileRepository } from '../repositories/user-profile.repository';
import { GetOrCreateUserProfileUseCase } from './get-or-create-user-profile.use-case';

@Injectable()
export class UnlinkUserProfileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userProfileRepository: UserProfileRepository,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
  ) {}

  async execute(): Promise<UserProfileEntity> {
    this.logger.info('Unlinking profile');
    const profile = await this.getOrCreateUserProfileUseCase.execute();
    profile.auth0Id = null;
    profile.email = null;
    profile.name = null;
    profile.avatarUrl = null;
    profile.isLinked = false;
    const saved = await this.userProfileRepository.save(profile);
    this.logger.info('Completed unlinking profile');
    return saved;
  }
}
